'use server';

import {cookies,headers} from 'next/headers';
import {isIP} from 'node:net';
import {timingSafeEqual} from 'node:crypto';
import {guidedTrialStore} from '../../../../lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE, GUIDED_TRIAL_ACCESS_MAX_AGE_SECONDS} from '../../../../lib/trials/room-auth';
import {managedPocketClaimsPerConnection,usesManagedPocket} from '../../../../lib/trials/managed-pocket-wallet';
import {claimPreparedResource} from '../../../../lib/trials/prepared-resources';
import {consumeTrialResourceClaim,trialClaimConnection} from '../../../../lib/trials/resource-claim-throttle';
import {prepareResourceForSession} from '../../../../lib/trials/prepared-entry';
import {trialAdmissionsPaused} from '../../../../lib/trials/admissions';

export async function startGuidedTrial(packId: string, selfReported: boolean, previewCode = '') {
  if (trialAdmissionsPaused()) throw new Error('New Trial Room admissions are paused.');
  if (selfReported !== true) throw new Error('Confirm the private-session and self-report note before starting.');
  if (packId === process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK) {
    const requiredCode=process.env.TRYCOVE_MANAGED_POCKET_PREVIEW_ACCESS;
    if (!requiredCode) return null;
    if (typeof previewCode !== 'string' || previewCode.length > 128) return null;
    const received = Buffer.from(previewCode.trim());
    const expected = Buffer.from(requiredCode);
    if (received.length !== expected.length || !timingSafeEqual(received,expected)) return null;
  }
  const created = await guidedTrialStore.createSession(packId, selfReported);
  const path = `/trials/rooms/${packId}/sessions/${created.sessionId}`;
  (await cookies()).set(GUIDED_TRIAL_ACCESS_COOKIE, created.accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' || Boolean(process.env.TRYCOVE_ROOM_PREVIEW_HOST),
    sameSite: 'strict',
    path,
    maxAge: GUIDED_TRIAL_ACCESS_MAX_AGE_SECONDS,
  });
  const loaded=await guidedTrialStore.loadSession(created.sessionId,created.accessToken);
  if(usesManagedPocket(packId,loaded?.definition.preparedResource?.applicationId)){
    const secret=process.env.TRYCOVE_MANAGED_PREVIEW_THROTTLE_SECRET ?? process.env.TRYCOVE_CLAIM_THROTTLE_SECRET;
    const incoming=await headers();
    const address=trialClaimConnection(incoming);
    if(secret && (isIP(address) || address==='local-development') &&
      await consumeTrialResourceClaim(address,packId,secret,undefined,undefined,managedPocketClaimsPerConnection())){
      await claimPreparedResource(created.sessionId,packId,created.accessToken);
    }
  } else if (loaded?.definition.preparedResource?.assignOnStart) {
    await prepareResourceForSession(loaded,created.accessToken,await headers(),undefined,'start')
      .catch(() => console.warn('Automatic trial preparation could not complete.'));
  }
  return {sessionId: created.sessionId, startedAt: created.startedAt.toISOString()};
}
