import {and, eq, inArray, isNull, or, sql} from 'drizzle-orm';
import {alias} from 'drizzle-orm/pg-core';
import {db} from '../db';
import {publicData} from '../public-cache';
import {evidence, opportunities, preparedResources, projects, trialPacks, trialPackVersions} from '../schema';
import {DefinitionSchema, DraftSchema, ORGANIZER_REQUEST_VERIFICATION, PRODUCT_WORKSPACE_REQUEST_VERIFICATION} from './room-definitions';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = typeof db | Transaction;

export async function readTrialPack(id: string, reader: Reader = db, lock = false) {
  const query = reader.select().from(trialPacks).where(eq(trialPacks.id, id));
  const [pack] = await (lock ? query.for('update') : query);
  if (!pack || pack.publishedVersion === null) return null;
  const definition = await readPackVersion(id, pack.publishedVersion, reader);
  return {pack, definition};
}

export async function readPublicTrialPack(id: string, reader: Reader = db, lock = false) {
  const room = await readTrialPack(id, reader, lock);
  if (!room || room.pack.moderationHidden) return null;
  const [product] = await reader.select({state: projects.registryState, hidden: projects.moderationHidden}).from(projects)
    .where(eq(projects.id, room.definition.product.id));
  if (product?.hidden || (product?.state && product.state !== 'published')) return null;
  return room;
}

export async function readPackVersion(id: string, version: number, reader: Reader = db) {
  const [row] = await reader.select().from(trialPackVersions).where(and(
    eq(trialPackVersions.packId, id), eq(trialPackVersions.version, version),
  ));
  if (!row) throw new Error('Trial Pack version is unavailable.');
  return DefinitionSchema.parse(JSON.parse(row.definition));
}

export async function listTrialDrafts(projectIds?: string[]) {
  if (projectIds?.length === 0) return [];
  const published = alias(trialPackVersions, 'published_definition');
  const rows = await db.select({pack: trialPacks, definition: trialPackVersions.definition, published: published.definition})
    .from(trialPacks)
    .innerJoin(trialPackVersions, and(eq(trialPackVersions.packId, trialPacks.id), eq(trialPackVersions.version, trialPacks.latestVersion)))
    .leftJoin(published, and(eq(published.packId, trialPacks.id), eq(published.version, trialPacks.publishedVersion)))
    .where(projectIds ? inArray(sql<string>`${trialPackVersions.definition}::jsonb -> 'product' ->> 'id'`, projectIds) : undefined)
    .orderBy(trialPacks.id);
  return rows.map(row => ({
    pack: row.pack,
    definition: DefinitionSchema.parse(JSON.parse(row.definition)),
    published: row.published ? DefinitionSchema.parse(JSON.parse(row.published)) : null,
  }));
}

export const listPublishedTrials = publicData('published-trials', async () => {
  const rows = await db.select({definition: trialPackVersions.definition, name: projects.name, state: projects.registryState}).from(trialPacks)
    .innerJoin(trialPackVersions, and(eq(trialPacks.id, trialPackVersions.packId),
      eq(trialPacks.publishedVersion, trialPackVersions.version)))
    .leftJoin(projects, sql`${trialPackVersions.definition}::jsonb -> 'product' ->> 'id' = ${projects.id}`)
    .where(and(eq(trialPacks.state, 'published'), eq(trialPacks.moderationHidden, false),
      or(isNull(projects.id), eq(projects.moderationHidden, false)),
      or(isNull(projects.registryState), eq(projects.registryState, 'published')))).orderBy(trialPacks.id);
  return rows.map(row => {
    const definition = DefinitionSchema.parse(JSON.parse(row.definition));
    return row.state && row.name ? {...definition, product: {...definition.product, name: row.name}} : definition;
  });
});

/** The open trials whose product, and request if they answer one, are still there. */
export const startableTrials = publicData('startable-trials', async () => {
  const rooms = await listPublishedTrials();
  const productIds = [...new Set(rooms.map(room => room.product.id))];
  const requestIds = [...new Set(rooms.flatMap(room => room.problemMap?.opportunityId ?? []))];
  const [products, requests] = await Promise.all([
    productIds.length ? db.select({id: projects.id}).from(projects).where(inArray(projects.id, productIds)) : [],
    requestIds.length ? db.select({id: opportunities.id}).from(opportunities).where(inArray(opportunities.id, requestIds)) : [],
  ]);
  const there = new Set([...products, ...requests].map(row => row.id));
  return new Set(rooms.filter(room => there.has(room.product.id) &&
    (!room.problemMap?.opportunityId || there.has(room.problemMap.opportunityId))).map(room => room.id));
});

export async function saveTrialDraft(input: unknown, database = db,
  authorize?: (tx: Transaction, productId: string) => Promise<void>,
  options: {mode?: 'create' | 'edit'; requestContext?: 'product-workspace' | 'organizer'} = {}) {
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
        : PRODUCT_WORKSPACE_REQUEST_VERIFICATION};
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
  if (state === 'published' && before) {
    if (before.moderationHidden) throw new Error('This trial has been hidden by an organizer.');
    const definition = await readPackVersion(id, before.latestVersion, tx);
    const [product] = await tx.select({state: projects.registryState, hidden: projects.moderationHidden}).from(projects).where(eq(projects.id, definition.product.id));
    if (product?.hidden) throw new Error('This product has been hidden by an organizer.');
    if (product?.state && product.state !== 'published') throw new Error('Publish the product listing before publishing its trials.');
  }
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
