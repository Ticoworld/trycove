import {randomUUID} from 'node:crypto';
import {and, count, eq, gt, isNotNull, or} from 'drizzle-orm';
import {z} from 'zod';
import {lockProjectPermission} from './authorization';
import {db} from './db';
import {appUsers, authorizationAudit, ownershipClaims, projectMemberships, projects} from './schema';

const website = z.url({protocol: /^https$/}).max(500).refine(value => {
  const url = new URL(value);
  return !url.username && !url.password;
}, 'Use an HTTPS link without credentials.');
export const registryDetails = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().min(15).max(600),
  website: z.union([z.literal(''), website]),
  repository: z.union([z.literal(''), z.string().max(200).regex(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/?$/i)]),
});

export async function registerProduct(userId: string, input: unknown, database = db) {
  const details = registryDetails.parse(input);
  const id = 'builder-' + randomUUID();
  await database.transaction(async tx => {
    await tx.select({id: appUsers.id}).from(appUsers).where(eq(appUsers.id, userId)).for('update');
    const [registrations] = await tx.select({count: count()}).from(projectMemberships)
      .innerJoin(projects, eq(projects.id, projectMemberships.projectId))
      .where(and(eq(projectMemberships.userId, userId), eq(projectMemberships.role, 'owner'), isNotNull(projects.registryState)));
    if (registrations.count >= 10) throw new Error('You have reached the limit of 10 registered products.');
    await tx.insert(projects).values({
      ...details, id, registryState: 'draft', website: details.website || null, repository: details.repository || null,
      sourceUrl: '', revision: 'builder-submitted', observedAt: new Date(),
    });
    await tx.insert(projectMemberships).values({projectId: id, userId, role: 'owner'});
    await tx.insert(authorizationAudit).values({actorId: userId, projectId: id, action: 'product-registered', detail: 'Builder-submitted listing'});
  });
  return id;
}

export async function updateProduct(userId: string, id: string, operation: 'save' | 'publish' | 'unpublish',
  input: unknown, database = db) {
  const details = operation === 'unpublish' ? null : registryDetails.parse(input);
  await database.transaction(async tx => {
    await lockProjectPermission(tx, userId, id, 'publish');
    const [product] = await tx.select().from(projects).where(eq(projects.id, id));
    if (!product?.registryState) throw new Error('This product cannot be edited through the registry.');
    if (product.moderationHidden) throw new Error('This listing is suspended pending organizer review.');
    const repository = details ? details.repository || null : product.repository;
    const now = new Date();
    if (repository !== product.repository) {
      await tx.update(ownershipClaims).set({status: 'revoked', decidedAt: now})
        .where(and(eq(ownershipClaims.projectId, id), or(eq(ownershipClaims.status, 'approved'), eq(ownershipClaims.status, 'pending'))));
    }
    await tx.update(projects).set({
      ...(details && {...details, website: details.website || null, repository}),
      registryState: operation === 'publish' ? 'published' : operation === 'unpublish' ? 'draft' : product.registryState,
      observedAt: now,
    }).where(eq(projects.id, id));
  });
}

export async function checkRecentActivity(tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: string, action: string, limit: number) {
  await tx.select({id: appUsers.id}).from(appUsers).where(eq(appUsers.id, userId)).for('update');
  const [recent] = await tx.select({count: count()}).from(authorizationAudit).where(and(
    eq(authorizationAudit.actorId, userId), eq(authorizationAudit.action, action),
    gt(authorizationAudit.createdAt, new Date(Date.now() - 86400000)),
  ));
  if (recent.count >= limit) throw new Error('Daily limit reached. Try again tomorrow.');
}
