'use server';

import {randomUUID} from 'node:crypto';
import {and, eq, isNull} from 'drizzle-orm';
import {revalidatePath} from 'next/cache';
import {refreshPublicData} from '../../lib/public-cache';
import {z} from 'zod';
import {requireOrganizer, requireUser} from '../../lib/authorization';
import {checkRecentActivity} from '../../lib/builder-registry';
import {db} from '../../lib/db';
import {qualifiedCatalogCondition} from '../../lib/qualified-map';
import {authorizationAudit, listingReports, projects, trialPacks} from '../../lib/schema';
import {trialSlug} from '../../lib/trials/room-definitions';
import {readPublicTrialPack} from '../../lib/trials/trial-packs';

export async function reportListing(projectId: string, trialId: string | undefined, _: string, form: FormData) {
  try {
    const user = await requireUser();
    const reason = z.enum(['spam','impersonation','unsafe-link','other']).parse(form.get('reason'));
    const detail = z.string().trim().max(1000).parse(form.get('detail'));
    return await db.transaction(async tx => {
      await checkRecentActivity(tx, user.id, 'listing-reported', 5);
      if (trialId) {
        const room = await readPublicTrialPack(trialSlug.parse(trialId), tx);
        if (room?.pack.state !== 'published' || room.definition.product.id !== projectId) return 'This trial is unavailable.';
      } else {
        const [project] = await tx.select({id: projects.id}).from(projects)
          .where(and(eq(projects.id, projectId), qualifiedCatalogCondition()));
        if (!project) return 'This listing is unavailable.';
      }
      const [report] = await tx.insert(listingReports).values({
        id: randomUUID(), reporterId: user.id, projectId, trialId, reason, detail,
      }).onConflictDoNothing().returning({id: listingReports.id});
      if (!report) return 'You already reported this listing.';
      await tx.insert(authorizationAudit).values({actorId: user.id, projectId, action: 'listing-reported', detail: report.id});
      return 'Report sent for organizer review.';
    });
  } catch (error) {
    return error instanceof Error && error.message === 'Daily limit reached. Try again tomorrow.'
      ? error.message : 'Could not submit the report. Sign in and check your entries.';
  }
}

export async function reviewListingReport(form: FormData) {
  const organizer = await requireOrganizer();
  const id = z.uuid().parse(form.get('id'));
  const decision = z.enum(['dismiss','hide']).parse(form.get('decision'));
  await db.transaction(async tx => {
    const [report] = await tx.update(listingReports).set({reviewedAt: new Date()})
      .where(and(eq(listingReports.id, id), isNull(listingReports.reviewedAt))).returning();
    if (!report) return;
    if (decision === 'hide') {
      if (report.trialId) await tx.update(trialPacks).set({moderationHidden: true}).where(eq(trialPacks.id, report.trialId));
      else await tx.update(projects).set({moderationHidden: true}).where(eq(projects.id, report.projectId));
    }
    await tx.insert(authorizationAudit).values({
      actorId: organizer.id, projectId: report.projectId, action: 'listing-report-' + decision, detail: id,
    });
  });
  refreshPublicData();
  revalidatePath('/account');
}
