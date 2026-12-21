'use server';

import {cookies,headers} from 'next/headers';
import {isIP} from 'node:net';
import {guidedTrialStore} from '../../../../lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE, GUIDED_TRIAL_ACCESS_MAX_AGE_SECONDS} from '../../../../lib/trials/room-auth';
import {managedPocketClaimsPerConnection,usesManagedPocket} from '../../../../lib/trials/managed-pocket-wallet';
import {claimPreparedResource} from '../../../../lib/trials/prepared-resources';
import {consumeTrialResourceClaim} from '../../../../lib/trials/resource-claim-throttle';

export async function startGuidedTrial(packId: string, selfReported: boolean) {
  if (selfReported !== true) throw new Error('Confirm the private-session and self-report note before starting.');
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
    const secret=process.env.TRYCOVE_CLAIM_THROTTLE_SECRET;
    const incoming=await headers();
    const address=incoming.get('x-nf-client-connection-ip')?.trim() || (process.env.NODE_ENV!=='production'?'local-development':'');
    if(secret && (isIP(address) || address==='local-development') &&
      await consumeTrialResourceClaim(address,packId,secret,undefined,undefined,managedPocketClaimsPerConnection())){
      await claimPreparedResource(created.sessionId,packId,created.accessToken);
    }
  }
  return {sessionId: created.sessionId, startedAt: created.startedAt.toISOString()};
}
