'use server';

import {cookies} from 'next/headers';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireUser} from '../../lib/authorization';
import {createPudgePool,enrollHostedPudgePool,managePudgePool,pudgeFundingEnabled,reservePudge} from '../../lib/trials/pudge-funding';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../lib/trials/room-auth';
import {txHash} from '../../lib/trials/pudge-chain';
import {trialSlug} from '../../lib/trials/room-definitions';

const ckb = z.coerce.number().int().min(61).max(100000);
const sessionKey = z.string().regex(/^[A-Za-z0-9_-]{16,40}$/);
const address = z.string().trim().max(254);
const safeErrors = new Set([
  'Choose a currently published trial version.', 'Check the pool addresses and limits.',
  'Open an active session to request funding.', 'This session already has a funding request.',
  'Funding is unavailable for this address or trial.', 'The funding cap has been reached.',
  'The pool has insufficient indexed CKB.', 'Resolve pending reservations before closing this pool.',
  'Close the pool before recording a sweep.', 'Transfer needs six confirmations and at most twelve inputs.',
  'Pudge output does not match the reservation.', 'Use only ordinary CKB cells from the dedicated pool address.',
  'Recovery requires a single sweep output to the saved recovery address.', 'Ordinary CKB cells remain at the pool address.',
  'Enter a Pudge address starting with ckt1.', 'Pudge RPC unavailable.',
  'The automatic payout must reconcile before this reservation can change.',
]);

function message(error:unknown) {
  if (error instanceof Error && safeErrors.has(error.message)) return error.message;
  return 'Funding update failed. Check your Pudge address, transaction details or workspace access.';
}

export async function configurePool(projectId:string, _:string, form:FormData) {
  if (!pudgeFundingEnabled()) return 'Pudge funding is unavailable.';
  try {
    const user = await requireUser();
    await createPudgePool({projectId,userId:user.id,packId:trialSlug.parse(form.get('packId')),
      version:z.coerce.number().int().positive().parse(form.get('version')),address:address.parse(form.get('address')),
      recoveryAddress:address.parse(form.get('recoveryAddress')),budgetCkb:ckb.parse(form.get('budget')),
      allocationCkb:ckb.parse(form.get('allocation'))});
    revalidatePath('/builder/'+encodeURIComponent(projectId));
    return '';
  } catch (error) {return message(error);}
}

export async function managePool(projectId:string, poolId:string, _:string, form:FormData) {
  if (!pudgeFundingEnabled()) return 'Pudge funding is unavailable.';
  try {
    const user = await requireUser();
    const operation=z.enum(['pay','cancel','close','recover','revoke']).parse(form.get('operation'));
    await managePudgePool({projectId,poolId,userId:user.id,operation,
      sessionId:operation==='pay'||operation==='cancel'?sessionKey.parse(form.get('sessionId')):'',
      hash:operation==='pay'||operation==='recover'?txHash.parse(form.get('transaction')):'',
      index:operation==='pay'?z.coerce.number().int().min(0).max(10000).parse(form.get('index')):0});
    revalidatePath('/builder/'+encodeURIComponent(projectId));
    return '';
  } catch (error) {return message(error);}
}

export async function requestPudge(packId:string, sessionId:string, _:string, form:FormData) {
  if (!pudgeFundingEnabled()) return 'Pudge funding is unavailable.';
  try {
    const {controlledFunding,fundedRoom,fundedParticipant,trialAccountAccess}=await import('../../lib/trials/funded-admission');
    const {readPrivateTrial}=await import('../../lib/trials/private-trial-access');
    if(controlledFunding()&&(!fundedRoom(packId)||!await fundedParticipant()||
       !await readPrivateTrial(packId,sessionId)||!await trialAccountAccess(sessionId,true)))return 'Funding requires an invited trial.';
    const user = await requireUser();
    const token = (await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
    if (!token) return 'Open your trial session to request funding.';
    await reservePudge({userId:user.id,token,sessionId:sessionKey.parse(sessionId),address:address.parse(form.get('address'))});
    const sessionPath = `/trials/rooms/${trialSlug.parse(packId)}/sessions/${sessionId}`;
    revalidatePath(sessionPath);
    if (packId===process.env.TRYCOVE_FIBER_TRIAL_PACK) {
      revalidatePath(`${sessionPath}/fiber`);
    }
    return '';
  } catch (error) {return message(error);}
}

export async function configureHostedPool(projectId:string, _:string, form:FormData) {
  if (!pudgeFundingEnabled()) return 'Pudge funding is unavailable.';
  try {
    const user=await requireUser();
    if (form.get('consent')!=='yes') return 'Confirm the hosted payout limits first.';
    await enrollHostedPudgePool({projectId,userId:user.id,packId:trialSlug.parse(form.get('packId')),
      version:z.coerce.number().int().positive().parse(form.get('version')),budgetCkb:ckb.parse(form.get('budget')),
      allocationCkb:ckb.parse(form.get('allocation'))});
    revalidatePath('/builder/'+encodeURIComponent(projectId));
    return '';
  } catch (error) {
    if (error instanceof Error && ['Hosted enrollment is unavailable or outside the approved limits.',
      'The dedicated balance must cover the budget and change reserve, with at most one extra CKB for fees.'].includes(error.message)) return error.message;
    return message(error);
  }
}
