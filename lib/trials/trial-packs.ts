import {and, eq, isNull, sql} from 'drizzle-orm';
import {db} from '../db';
import {evidence, opportunities, preparedResources, projects, trialPacks, trialPackVersions} from '../schema';
import {DefinitionSchema, DraftSchema, ORGANIZER_REQUEST_VERIFICATION, PENDING_REQUEST_VERIFICATION, PRODUCT_WORKSPACE_REQUEST_VERIFICATION} from './room-definitions';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = typeof db | Transaction;

export async function readTrialPack(id: string, reader: Reader = db, lock = false) {
  const query = reader.select().from(trialPacks).where(eq(trialPacks.id, id));
  const [pack] = await (lock ? query.for('update') : query);
  if (!pack || pack.publishedVersion === null) return null;
  const definition = await readPackVersion(id, pack.publishedVersion, reader);
  return {pack, definition};
}

export async function readPackVersion(id: string, version: number, reader: Reader = db) {
  const [row] = await reader.select().from(trialPackVersions).where(and(
    eq(trialPackVersions.packId, id), eq(trialPackVersions.version, version),
  ));
  if (!row) throw new Error('Trial Pack version is unavailable.');
  return DefinitionSchema.parse(JSON.parse(row.definition));
}

export async function listPublishedTrials() {
  const rows = await db.select({definition: trialPackVersions.definition}).from(trialPacks)
    .innerJoin(trialPackVersions, and(eq(trialPacks.id, trialPackVersions.packId),
      eq(trialPacks.publishedVersion, trialPackVersions.version)))
    .where(eq(trialPacks.state, 'published')).orderBy(trialPacks.id);
  return rows.map(row => DefinitionSchema.parse(JSON.parse(row.definition)));
}

export async function saveTrialDraft(input: unknown, database = db,
  authorize?: (tx: Transaction, productId: string) => Promise<void>,
  options: {mode?: 'create' | 'edit'; requestContext?: 'product-workspace' | 'organizer' | 'pending'} = {}) {
  const draft = DraftSchema.parse(input);
  const mode = options.mode ?? 'create';
  return database.transaction(async tx => {
    await authorize?.(tx, draft.productId);
    const [product] = await tx.select().from(projects).where(eq(projects.id, draft.productId));
    if (!product) throw new Error('Choose an existing project ID.');
    const {request, productId, ...fields} = draft;
    let provenance;
    let problemMap;
    if (request.kind === 'externally-sourced') {
      const [source] = await tx.select({evidence, opportunity: opportunities}).from(evidence)
        .innerJoin(opportunities, eq(evidence.opportunityId, opportunities.id))
        .where(and(eq(evidence.id, request.evidenceId), eq(opportunities.projectA, productId),
          eq(opportunities.kind, 'user-testing')));
      if (!source) throw new Error('Choose evidence from a testing request for this product.');
      provenance = {kind: request.kind, text: source.evidence.claim, sourceUrl: source.evidence.sourceUrl,
        revision: source.evidence.revision, verification: source.evidence.verification};
      problemMap = {slug: 'unclassified', opportunityId: source.opportunity.id, sourceUrl: source.evidence.sourceUrl};
    } else {
      provenance = {...request, verification: options.requestContext === 'organizer'
        ? ORGANIZER_REQUEST_VERIFICATION
        : options.requestContext === 'pending' ? PENDING_REQUEST_VERIFICATION : PRODUCT_WORKSPACE_REQUEST_VERIFICATION};
    }
    const [existing] = await tx.select().from(trialPacks).where(eq(trialPacks.id, draft.id)).for('update');
    if (existing && mode === 'create') throw new Error('A trial already uses this link name. Change the link name and try again.');
    if (!existing && mode === 'edit') throw new Error('This trial is no longer available. Return to trial management and reopen it.');
    if (existing?.state === 'closed') throw new Error('This trial is closed and can no longer be edited.');

    const [pack] = existing
      ? await tx.update(trialPacks).set({latestVersion: sql`${trialPacks.latestVersion} + 1`})
        .where(eq(trialPacks.id, draft.id)).returning()
      : await tx.insert(trialPacks).values({id: draft.id, state: 'draft', latestVersion: 1}).returning();
    if (existing) {
      const previous = await readPackVersion(pack.id, pack.latestVersion - 1, tx);
      if (previous.product.id !== productId) throw new Error('A trial keeps its original product.');
    }
    const definition = DefinitionSchema.parse({...fields, product: {id: product.id, name: product.name},
      version: String(pack.latestVersion), request: provenance, problemMap});
    await tx.insert(trialPackVersions).values({packId: pack.id, version: pack.latestVersion,
      definition: JSON.stringify(definition)});
    return pack;
  });
}

export async function setTrialPackState(id: string, version: number, state: 'published' | 'paused' | 'closed', database = db,
  authorize?: (tx: Transaction, productId: string) => Promise<void>) {
  return database.transaction(async tx => {
    if (authorize) {
      const [room] = await tx.select().from(trialPacks).where(eq(trialPacks.id,id));
      if (!room) throw new Error('Trial Pack is unavailable.');
      const definition = await readPackVersion(id,room.latestVersion,tx);
      await authorize(tx,definition.product.id);
    }
  const [before] = await tx.select().from(trialPacks).where(eq(trialPacks.id,id)).for('update');
  const [pack] = await tx.update(trialPacks).set(state === 'published' ? {state, publishedVersion: version} : {state})
    .where(and(eq(trialPacks.id, id), eq(trialPacks.latestVersion, version),
      state === 'paused' ? eq(trialPacks.state, 'published') : sql`${trialPacks.state} <> 'closed'`)).returning();
  if (!pack) throw new Error('The room changed or this transition is unavailable. Reload and review it.');
  if (state === 'published' && before?.publishedVersion && before.publishedVersion !== version) {
    const previous = await readPackVersion(id,before.publishedVersion,tx);
    const next = await readPackVersion(id,version,tx);
    const compatible = previous.preparedResource && next.preparedResource &&
      JSON.stringify(previous.preparedResource) === JSON.stringify(next.preparedResource) &&
      JSON.stringify(previous.application) === JSON.stringify(next.application);
    if (compatible) await tx.update(preparedResources).set({packVersion:version}).where(and(
      eq(preparedResources.packId,id),eq(preparedResources.packVersion,before.publishedVersion),
      eq(preparedResources.retired,false),isNull(preparedResources.assignedSessionId)));
  }
  });
}
