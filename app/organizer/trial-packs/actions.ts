'use server';

import {lockProjectPermission,requireUser} from '../../../lib/authorization';
import {db} from '../../../lib/db';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {refreshPublicData} from '../../../lib/public-cache';
import {z} from 'zod';
import {hasOrganizerSession} from '../../../lib/organizer-auth';
import {DraftSchema,trialSlug} from '../../../lib/trials/room-definitions';
import {saveTrialDraft, setTrialPackState} from '../../../lib/trials/trial-packs';
import {checkRecentActivity} from '../../../lib/builder-registry';
import {authorizationAudit} from '../../../lib/schema';

const page = '/organizer/trial-packs';

export type DraftActionState = {kind:'idle'|'error';message:string};
const draftMessages = new Set([
  'A trial already uses this link name. Change the link name and try again.',
  'This trial is no longer available. Return to trial management and reopen it.',
  'This trial is closed and can no longer be edited.',
  'Choose evidence from a testing request for this product.',
  'A trial keeps its original product.',
  'Daily limit reached. Try again tomorrow.',
]);

export async function saveDraft(_previous: DraftActionState, form: FormData): Promise<DraftActionState> {
  let destination: string;
  let productId: string;
  try {
    const raw = z.string().max(150_000).parse(form.get('definition'));
    let draft = DraftSchema.parse(JSON.parse(raw));
    const builderContext = form.get('workflow') === 'builder';
    const organizer = !builderContext && await hasOrganizerSession();
    const user = organizer ? null : await requireUser();
    const mode = z.enum(['create','edit']).parse(form.get('mode'));
    if (builderContext && form.get('project') !== draft.productId) {
      return {kind:'error',message:'This trial is outside the selected product workspace. Return to that workspace and try again.'};
    }
    if (builderContext && draft.request.kind === 'builder-declared') {
      draft = {...draft, request:{kind:'builder-declared',text:draft.request.text}};
    }
    const saved = await saveTrialDraft(draft, db, user ? async (tx, productId) => {
      const action = mode === 'create' ? 'trial-draft-created' : 'trial-draft-edited';
      await checkRecentActivity(tx, user.id, action, mode === 'create' ? 10 : 60);
      await lockProjectPermission(tx,user.id,productId,'edit');
      await tx.insert(authorizationAudit).values({actorId:user.id,projectId:productId,action,detail:draft.id});
    } : undefined, {mode,requestContext:builderContext?'product-workspace':'organizer'});
    const project = builderContext || user ? '&project=' + encodeURIComponent(draft.productId) + (builderContext?'&workflow=builder':'') : '';
    productId = draft.productId;
    destination = `${page}?room=${saved.id}${project}&notice=saved&draft=${saved.latestVersion}`;
  } catch (error) {
    if (error instanceof z.ZodError) {
      return {kind:'error',message:'Some trial details are missing or invalid. Check the required fields in each step, then try again.'};
    }
    return {kind:'error',message:error instanceof Error && draftMessages.has(error.message)
      ? error.message
      : 'Trycove could not save this draft. Your entries are still here; check your connection and try again.'};
  }
  revalidatePath(page);
  revalidatePath('/builder/'+encodeURIComponent(productId));
  redirect(destination);
}

export async function changeState(form: FormData) {
  const builderContext = form.get('workflow') === 'builder';
  const organizer = !builderContext && await hasOrganizerSession();
  const user = organizer ? null : await requireUser();
  const project = (builderContext || user) ? z.string().min(1).max(200).parse(form.get('project')) : '';
  const scope = project ? '&project=' + encodeURIComponent(project) + (builderContext?'&workflow=builder':'') : '';
  const id = trialSlug.parse(form.get('id'));
  try {
    await setTrialPackState(id, z.coerce.number().int().positive().parse(form.get('version')),
      z.enum(['published','paused','closed']).parse(form.get('state')),db,user ? async (tx, productId) => {
      if (productId !== project) throw new Error('Project permission is required.');
      await lockProjectPermission(tx,user.id,productId,'publish');
    } : undefined);
  } catch (error) {
    const allowed = ['Publish the product listing before publishing its trials.', 'This trial has been hidden by an organizer.', 'This product has been hidden by an organizer.'];
    const message = error instanceof Error && allowed.includes(error.message)
      ? error.message : 'Reload and review the room before changing its state.';
    redirect(`${page}?room=${id}${scope}&error=${encodeURIComponent(message)}`);
  }
  revalidatePath(page);
  if(project) revalidatePath('/builder/'+encodeURIComponent(project));
  revalidatePath('/trials');
  revalidatePath('/trials/rooms/'+id);
  refreshPublicData();
  redirect(`${page}?room=${id}${scope}&notice=updated`);
}
