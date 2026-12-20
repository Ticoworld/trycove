import 'server-only';
import {cache} from 'react';
import {and, inArray, sql} from 'drizzle-orm';
import {db} from './db';
import {whenTableExists} from './optional-table';
import {projects, opportunities} from './schema';
import {qualifiedCatalogCondition} from './qualified-map';
import {authenticatedUser, checkProjectPermission} from './authorization';
import {hasOrganizerSession} from './organizer-auth';

type Opportunity = typeof opportunities.$inferSelect;

const managedOpportunityIds = cache(async () => new Set((await whenTableExists(() =>
  db.execute<{opportunity_id:string}>(sql`select opportunity_id from connection_operations where publication <> 'legacy'`)))
  ?.rows.map(record => record.opportunity_id) ?? []));

/** Every opportunity, read once per request however many parts of a page need it. Not yet filtered for visibility. */
export const listOpportunities = cache(async () => {
  // Whoever asks for these filters them next, so the list that needs is already on its way. The filter reports any failure.
  managedOpportunityIds().catch(() => {});
  return db.select().from(opportunities);
});

/** Pass `known` when the caller already holds the ids that satisfy qualifiedCatalogCondition(), to save asking again. */
export async function publicOpportunityIds(rows: Opportunity[], known?: ReadonlySet<string>) {
  const ids = [...new Set(rows.flatMap(row => [row.projectA, ...(row.projectB ? [row.projectB] : [])]))];
  if (!ids.length) return new Set<string>();
  const [visible, managed] = await Promise.all([
    known ?? db.select({id: projects.id}).from(projects).where(and(inArray(projects.id, ids), qualifiedCatalogCondition()))
      .then(found => new Set(found.map(row => row.id))),
    managedOpportunityIds(),
  ]);
  return new Set(rows.filter(row => !managed.has(row.id) && row.status !== 'needs-review' && visible.has(row.projectA) &&
    (!row.projectB || visible.has(row.projectB))).map(row => row.id));
}

export async function canManageOpportunity(row: Opportunity) {
  if (await hasOrganizerSession()) return true;
  const user = await authenticatedUser();
  if (!user) return false;
  // Every private project in the candidate requires editor permission.
  const ids = [row.projectA, ...(row.projectB ? [row.projectB] : [])];
  const visible = new Set((await db.select({id: projects.id}).from(projects)
    .where(and(inArray(projects.id, ids), qualifiedCatalogCondition()))).map(project => project.id));
  let editor = false;
  for (const id of [row.projectA, ...(row.projectB ? [row.projectB] : [])]) {
    const allowed = await checkProjectPermission(db, user.id, id, 'edit').then(() => true, () => false);
    editor ||= allowed;
    if (!visible.has(id) && !allowed) return false;
  }
  return editor;
}

export async function canViewOpportunity(row: Opportunity) {
  return (await publicOpportunityIds([row])).has(row.id) || await canManageOpportunity(row);
}
