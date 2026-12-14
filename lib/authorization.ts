import {and, desc, eq} from 'drizzle-orm';
import {cache} from 'react';
import {db} from './db';
import {appUsers, authorizationAudit, ownershipClaims, projectMemberships, projects} from './schema';

export const authenticatedUser = cache(async () => {
  const auth=await import('./neon-auth');
  if (!auth.authConfigured()) return null;
  const {data, error} = await auth.serverAuth().getSession();
  return error ? null : data?.user ?? null;
});

export async function ensureProfile(id: string) {
  await db.insert(appUsers).values({id}).onConflictDoNothing();
}

export async function requireUser() {
  const user = await authenticatedUser();
  if (!user) throw new Error('Sign in to continue.');
  await ensureProfile(user.id);
  return user;
}

export async function isOrganizer(id: string) {
  const [profile] = await db.select({organizer: appUsers.organizer}).from(appUsers).where(eq(appUsers.id, id));
  return profile?.organizer === true;
}

export async function requireOrganizer() {
  const user = await requireUser();
  if (!await isOrganizer(user.id)) throw new Error('Organizer access is required.');
  return user;
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function checkProjectPermission(reader: typeof db | Transaction, userId: string, projectId: string,
  permission: 'edit' | 'publish' | 'membership') {
  const [membership] = await reader.select().from(projectMemberships).where(and(
    eq(projectMemberships.projectId, projectId), eq(projectMemberships.userId, userId),
  ));
  if (!membership || (permission !== 'edit' && membership.role !== 'owner')) {
    throw new Error('Project permission is required.');
  }
}

export async function lockProjectPermission(tx: Transaction, userId: string, projectId: string,
  permission: 'edit' | 'publish') {
  await tx.select({id: projects.id}).from(projects).where(eq(projects.id, projectId)).for('update');
  await checkProjectPermission(tx, userId, projectId, permission);
}

export async function requireProjectPermission(projectId: string, permission: 'edit' | 'publish' | 'membership') {
  const user = await requireUser();
  await checkProjectPermission(db, user.id, projectId, permission);
  return user;
}

// An introducer may prepare a private draft while ownership verification is pending.
// This does not grant product membership or permission to publish.
export async function checkTrialDraftPermission(reader: typeof db | Transaction, userId: string, projectId: string) {
  try { await checkProjectPermission(reader, userId, projectId, 'edit'); return; } catch { /* Check the narrow provisional path. */ }
  if (!projectId.startsWith('organizer-ref-')) throw new Error('Project permission is required.');
  const [introduction] = await reader.select({id: projects.id}).from(projects)
    .innerJoin(authorizationAudit, and(eq(authorizationAudit.projectId, projects.id),
      eq(authorizationAudit.actorId, userId), eq(authorizationAudit.action, 'product-introduced')))
    .where(and(eq(projects.id, projectId), eq(projects.revision, 'builder-submitted'))).limit(1);
  if (!introduction) throw new Error('Project permission is required.');
  const [claim] = await reader.select({status: ownershipClaims.status}).from(ownershipClaims)
    .where(and(eq(ownershipClaims.projectId, projectId), eq(ownershipClaims.userId, userId)))
    .orderBy(desc(ownershipClaims.createdAt), desc(ownershipClaims.id)).limit(1);
  // Challenge expiry stops verification, not work on the private draft.
  if (claim?.status !== 'pending') throw new Error('Project permission is required.');
}

export async function lockTrialDraftPermission(tx: Transaction, userId: string, projectId: string) {
  await tx.select({id: projects.id}).from(projects).where(eq(projects.id, projectId)).for('update');
  await checkTrialDraftPermission(tx, userId, projectId);
}
