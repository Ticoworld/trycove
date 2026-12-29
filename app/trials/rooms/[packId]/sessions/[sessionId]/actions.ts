'use server';

import {formField} from '../../../../../../lib/trials/form-field';
import {cookies,headers} from 'next/headers';
import {notFound} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {refreshPublicData} from '../../../../../../lib/public-cache';
import {GuidedTrialStatusSchema, guidedTrialStore} from '../../../../../../lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../../../../../lib/trials/room-auth';
import {prepareResourceForSession} from '../../../../../../lib/trials/prepared-entry';
import {issuePlaygroundHandoff} from '../../../../../../lib/trials/playground-handoffs';
import {playgroundApplication} from '../../../../../../lib/trials/playground-apps';
import {readPrivateTrial} from '../../../../../../lib/trials/private-trial-access';

export async function beginPlayground(form:FormData) {
  const loaded=await authorizedTrial(form);
  const token=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  const applicationId=loaded.definition.preparedResource?.applicationId ?? 'legacy';
  const application=playgroundApplication(applicationId);
  if(!token || !application || !loaded.definition.preparedResource || loaded.session.completedAt) {
    return null;
  }
  if(form.get('provision')==='1') {
    if(!application.provisionPacks.includes(loaded.session.packId))return null;
    const error=await prepareResourceForSession(loaded,token,await headers());
    if(error)return {blocked:error};
  }
  const ticket=await issuePlaygroundHandoff(loaded.session.id,loaded.session.packId,token,application.origin,undefined,applicationId);
  if(!ticket) return null;
  const origin=application.origin;
  let instructionNumber=0;
  const guide={steps:loaded.definition.tasks.flatMap(task=>(task.guide?.length?task.guide:[task.instructions]).map(instructions=>({
    id:`instruction-${++instructionNumber}`,title:task.title,instructions,observe:task.observe,
  })))};
  const returnPath=`/trials/rooms/${encodeURIComponent(loaded.session.packId)}/sessions/${encodeURIComponent(loaded.session.id)}`;
  return {token:ticket.token,launchUrl:ticket.launchUrl,origin,expiresAt:ticket.expiresAt.toISOString(),guide,returnPath};
}

export async function claimResource(_state:string,form:FormData):Promise<string> {
  const loaded=await authorizedTrial(form);
  const token=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  if(!token || !loaded.definition.preparedResource || loaded.session.completedAt)notFound();
  const result=await prepareResourceForSession(loaded,token,await headers());
  revalidatePath(`/trials/rooms/${loaded.session.packId}/sessions/${loaded.session.id}`);
  return result;
}

export async function saveGuidedTrialStep(formData: FormData) {
  const packId = formField(formData, 'packId');
  const sessionId = formField(formData, 'sessionId');
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(sessionId)) notFound();
  const token = (await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  if (!token) notFound();
  const parsedStatus = GuidedTrialStatusSchema.safeParse(formField(formData, 'status'));
  const taskId = formField(formData, 'taskId');
  const note = formField(formData, 'note');
  const failureEvidence = formField(formData, 'failureEvidence');
  if (!parsedStatus.success || note.length > 1200 || failureEvidence.length > 1200) throw new Error('Choose an outcome and keep each observation under 1,200 characters.');
  const result = await guidedTrialStore.recordStep({sessionId, packId, accessToken: token, taskId, status: parsedStatus.data, note, failureEvidence});
  if (!result.ok) {
    if (result.reason === 'unavailable') notFound();
    throw new Error(result.reason === 'finished' ? 'This session is finished and read-only.' : 'The task or note is invalid.');
  }
  revalidatePath(`/trials/rooms/${packId}/sessions/${sessionId}`);
}

export async function finishGuidedTrial(formData: FormData) {
  const packId = formField(formData, 'packId');
  const sessionId = formField(formData, 'sessionId');
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(sessionId)) notFound();
  const token = (await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  if (!token) notFound();
  const result = await guidedTrialStore.finishSession({sessionId, packId, accessToken: token});
  if (!result.ok) notFound();
  revalidatePath(`/trials/rooms/${packId}/sessions/${sessionId}`);
  return {ok: true};
}

/** One press: save the answer, close the trial if it is over, and deliver it to the product's owner. */
export async function sendTrialFeedback(formData: FormData) {
  const loaded = await authorizedTrial(formData);
  const token = (await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  if (!token) notFound();
  const taskId = formField(formData, 'taskId');
  const finish = formField(formData, 'finish') === '1';
  // A retry after the trial was already closed only has the delivery left to do.
  if (!loaded.session.completedAt || !finish) {
    if (taskId) await saveGuidedTrialStep(formData);
    if (finish) await finishGuidedTrial(formData);
  }
  const {sendFeedback} = await import('../../../../../../lib/handoffs');
  const sent = await sendFeedback({sessionId: loaded.session.id, sessionToken: token,
    sentTaskIds: taskId ? [taskId] : loaded.definition.tasks.map(task => task.id)});
  if (!sent) throw new Error('The feedback could not be delivered.');
  revalidatePath(`/trials/rooms/${loaded.session.packId}/sessions/${loaded.session.id}`);
  return {ok: true};
}

export async function linkTrialParticipation(form: FormData) {
  const {requireUser} = await import('../../../../../../lib/authorization');
  const {db} = await import('../../../../../../lib/db');
  const {trialParticipations} = await import('../../../../../../lib/schema');
  const user = await requireUser();
  if (form.get('consent') !== 'on') throw new Error('Explicit account-linking consent is required.');
  const loaded = await authorizedTrial(form);
  const [linked] = await db.insert(trialParticipations).values({
    sessionId: loaded.session.id, userId: user.id,
  }).onConflictDoNothing().returning();
  if (!linked) throw new Error('This session has already been linked.');
  revalidatePath('/account');
  revalidatePath('/trials/rooms/' + loaded.session.packId + '/sessions/' + loaded.session.id);
}

async function authorizedTrial(form: FormData) {
  const sessionId = formField(form, 'sessionId');
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(sessionId)) notFound();
  const access=await readPrivateTrial(formField(form,'packId'),sessionId);
  if(!access)notFound();
  return access.trial;
}

export async function changeListingConsent(form: FormData) {
  const {and, eq, isNull} = await import('drizzle-orm');
  const {db} = await import('../../../../../../lib/db');
  const {feedbackListingConsents, handoffReports} = await import('../../../../../../lib/schema');
  const loaded = await authorizedTrial(form);
  const reportId = formField(form, 'reportId');
  const [report] = await db.select({id: handoffReports.id}).from(handoffReports).where(and(
    eq(handoffReports.id, reportId), eq(handoffReports.sessionId, loaded.session.id),
    eq(handoffReports.kind, 'feedback'), isNull(handoffReports.revokedAt),
  ));
  if (!report) notFound();
  if (form.get('consent') === 'on') await db.insert(feedbackListingConsents).values({reportId}).onConflictDoNothing();
  else await db.delete(feedbackListingConsents).where(eq(feedbackListingConsents.reportId, reportId));
  refreshPublicData();
  revalidatePath('/results');
  revalidatePath('/trials/rooms/' + loaded.session.packId + '/sessions/' + loaded.session.id);
}
