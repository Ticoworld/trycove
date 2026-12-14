import {beforeAll, afterAll, describe, expect, it, vi} from 'vitest';
import {readdir, readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {eq} from 'drizzle-orm';
import * as schema from '../lib/schema';

const state = vi.hoisted(() => ({database: null as any, userId: '', githubId: '123'}));
vi.mock('../lib/db', () => ({db: new Proxy({}, {get: (_target, key) => {
  const value = Reflect.get(state.database, key); return typeof value === 'function' ? value.bind(state.database) : value;
}})}));
vi.mock('../lib/authorization', async importOriginal => ({...(await importOriginal<typeof import('../lib/authorization')>()), requireUser: async () => ({id: state.userId})}));
vi.mock('../lib/neon-auth', () => ({linkedGitHubId: async () => state.githubId}));
vi.mock('next/navigation', () => ({redirect: (url: string) => {throw new Error('REDIRECT:' + url)}}));
import {introduceProduct, startClaim, verifyClaim} from '../app/account/claims';
import {lockTrialDraftPermission} from '../lib/authorization';
import {saveTrialDraft, setTrialPackState, readPackVersion} from '../lib/trials/trial-packs';
import {PENDING_REQUEST_VERIFICATION} from '../lib/trials/room-definitions';

const client = new PGlite();
beforeAll(async () => {
  for (const file of (await readdir('migrations')).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort())
    await client.exec(await readFile(`migrations/${file}`, 'utf8'));
  state.database = drizzle(client, {schema}); state.userId = randomUUID();
  await state.database.insert(schema.appUsers).values({id: state.userId});
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({id: 42, full_name: 'alice/demo', fork: false, private: false, default_branch: 'main', owner: {id: 123, type: 'User'}}), {status: 200})));
}, 60000);
afterAll(async () => {vi.unstubAllGlobals(); await client.close()});

describe('unlisted product introduction', () => {
  it('keeps the product unlisted and grants no permission until repository ownership is verified', async () => {
    const form = new FormData(); form.set('name', 'Demo'); form.set('repository', 'https://github.com/alice/demo');
    await expect(introduceProduct(form)).rejects.toThrow('REDIRECT:/organizer/trial-packs?project=');
    const [product] = await state.database.select().from(schema.projects);
    const [claim] = await state.database.select().from(schema.ownershipClaims);
    expect(product.id).toMatch(/^organizer-ref-/);
    expect(claim).toMatchObject({projectId: product.id, method: 'personal', status: 'pending'});
    expect(await state.database.select().from(schema.projectMemberships)).toHaveLength(0);
    const authorize = async (tx: any, productId: string) => {
      const rows = await tx.select().from(schema.projectMemberships).where(eq(schema.projectMemberships.projectId, productId));
      if (!rows.some((row: any) => row.userId === state.userId && row.role === 'owner')) throw new Error('Forbidden');
    };
    const draft = {id: 'demo-trial', productId: product.id, title: 'Try search', description: 'Search the demo',
      request: {kind: 'builder-declared', text: 'Is search clear?'}, prerequisites: [],
      application: {name: 'Demo', url: 'https://example.com', network: 'Preview', version: '1'},
      tasks: [{id: 'search', title: 'Search', instructions: 'Search', expectedOutcome: 'Results appear', observe: ['Notice the results']}], safety: ['Use test data']};
    const draftAuthorize = (tx: any, id: string) => lockTrialDraftPermission(tx, state.userId, id);
    const otherUser = randomUUID();
    await state.database.insert(schema.appUsers).values({id: otherUser});
    const ownerId=state.userId; state.userId=otherUser;
    const forged=new FormData(); forged.set('projectId', product.id);
    await expect(startClaim(forged)).rejects.toThrow('Choose an existing Product Passport.');
    state.userId=ownerId;
    await state.database.insert(schema.ownershipClaims).values({id: randomUUID(), projectId: product.id, userId: otherUser,
      repository: product.repository, method: 'review', status: 'pending', evidence: '{}', expiresAt: new Date(Date.now() + 60000)});
    await expect(saveTrialDraft(draft, state.database, (tx: any, id: string) => lockTrialDraftPermission(tx, otherUser, id))).rejects.toThrow();
    await state.database.update(schema.ownershipClaims).set({expiresAt: new Date(Date.now() - 1000)}).where(eq(schema.ownershipClaims.id,claim.id));
    const pack = await saveTrialDraft(draft, state.database, draftAuthorize, {requestContext: 'pending'});
    await state.database.update(schema.ownershipClaims).set({status:'rejected'}).where(eq(schema.ownershipClaims.id,claim.id));
    await expect(saveTrialDraft(draft, state.database, draftAuthorize, {mode:'edit'})).rejects.toThrow();
    await state.database.update(schema.ownershipClaims).set({status:'pending',expiresAt:new Date(Date.now()+60000)}).where(eq(schema.ownershipClaims.id,claim.id));
    expect((await readPackVersion(pack.id, 1, state.database)).request?.verification).toBe(PENDING_REQUEST_VERIFICATION);
    await expect(setTrialPackState(pack.id, 1, 'published', state.database, authorize)).rejects.toThrow('Forbidden');
    const verify = new FormData(); verify.set('claimId', claim.id);
    await expect(verifyClaim(verify)).rejects.toThrow('REDIRECT:/organizer/trial-packs?project=');
    const [membership] = await state.database.select().from(schema.projectMemberships).where(eq(schema.projectMemberships.projectId, product.id));
    expect(membership).toMatchObject({userId: state.userId, role: 'owner'});
    expect((await readPackVersion(pack.id, 1, state.database)).tasks[0].expectedOutcome).toBe('Results appear');
    await setTrialPackState(pack.id, 1, 'published', state.database, authorize);
    const [published] = await state.database.select().from(schema.trialPacks);
    expect(published).toMatchObject({state: 'published', publishedVersion: 1});
    await expect(introduceProduct(form)).rejects.toThrow('This product source already has a listing.');
  }, 60000);
  it('accepts a product website without a repository and requires organizer review', async () => {
    const form=new FormData(); form.set('name','Website fixture'); form.set('repository','https://product.example/');
    await expect(introduceProduct(form)).rejects.toThrow('REDIRECT:/organizer/trial-packs?project=');
    const [product]=await state.database.select().from(schema.projects).where(eq(schema.projects.name,'Website fixture'));
    const [claim]=await state.database.select().from(schema.ownershipClaims).where(eq(schema.ownershipClaims.projectId,product.id));
    expect(product.repository).toBeNull(); expect(claim.method).toBe('review');
    expect(await state.database.select().from(schema.projectMemberships).where(eq(schema.projectMemberships.projectId,product.id))).toHaveLength(0);
  });
});
