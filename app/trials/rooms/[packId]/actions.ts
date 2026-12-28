'use server';

import {cookies,headers} from 'next/headers';
import {isIP} from 'node:net';
import {createGuidedTrialStore,guidedTrialStore} from '../../../../lib/trials/guided-room-store';
import {db} from '../../../../lib/db';
import {GUIDED_TRIAL_ACCESS_COOKIE, GUIDED_TRIAL_ACCESS_MAX_AGE_SECONDS} from '../../../../lib/trials/room-auth';
import {managedPocketClaimsPerConnection,usesManagedPocket} from '../../../../lib/trials/managed-pocket-wallet';
import {claimPreparedResource} from '../../../../lib/trials/prepared-resources';
import {consumeTrialResourceClaim,trialClaimConnection,trialStartAttemptAllowed} from '../../../../lib/trials/resource-claim-throttle';
import {prepareResourceForSession} from '../../../../lib/trials/prepared-entry';
import {trialAdmissionsPaused} from '../../../../lib/trials/admissions';
import {fundedEnrollmentCode,fundedParticipant,fundedRoom,validEnrollmentCode} from '../../../../lib/trials/funded-admission';
import {publicQuotaCell,quotaCellHandoffUrl} from '../../../../lib/trials/public-quota-cell';
import {readManagedWallet} from '../../../../lib/trials/managed-pocket-wallet';
import {authenticatedUser} from '../../../../lib/authorization';
import {readPublicTrialPack} from '../../../../lib/trials/trial-packs';
import {recoverableWalletProfile,recoverableWalletsConfigured} from '../../../../lib/trials/recoverable-wallet-profile';
import {reserveRecoverableWallet} from '../../../../lib/trials/recoverable-wallet';
import {PudgeCapacityUnavailable} from '../../../../lib/trials/pudge-funding';

export async function startGuidedTrial(packId: string, selfReported: boolean, previewCode = '') {
  if (trialAdmissionsPaused()) throw new Error('New Trial Room admissions are paused.');
  if (selfReported !== true) throw new Error('Confirm the private-session and self-report note before starting.');
  const publicEntry=publicQuotaCell(packId);
  const restricted=!publicEntry&&fundedRoom(packId);
  const room=restricted&&recoverableWalletsConfigured()?await readPublicTrialPack(packId):null;
  const recoverable=room&&recoverableWalletProfile(room.definition);
  if(!recoverable&&(room?.definition.preparedResource?.transactionPolicy||
    !restricted&&(await readPublicTrialPack(packId))?.definition.preparedResource?.transactionPolicy))return null;
  if(recoverable?.admission==='session'){
    if(room?.pack.state!=='published'||room.definition.readiness?.availability==='unavailable')return null;
    const connection=await startConnection(packId);
    if(!connection)return null;
    const capacityReached=new Error('Prepared wallet capacity reached.');
    try{
      const created=await db.transaction(async tx=>{
        // Taken with the wallet: a refusal rolls the connection's turn back too.
        if(!await claimTurn(connection,packId,1,tx))throw capacityReached;
        const session=await createGuidedTrialStore(tx).createSession(packId,selfReported);
        if(!await reserveRecoverableWallet(session.sessionId,session.accessToken,tx))throw capacityReached;
        return session;
      });
      return await openSession(packId,created);
    }catch(error){
      if(error===capacityReached||error instanceof PudgeCapacityUnavailable)return null;
      throw error;
    }
  }
  const account=restricted ? await (recoverable?authenticatedUser():fundedParticipant()) : null;
  if(restricted&&!account)return null;
  if(!publicEntry&&!recoverable&&(restricted||packId===process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK)&&
    !validEnrollmentCode(fundedEnrollmentCode(packId),previewCode))return null;
  if(publicEntry){
    const connection=await startConnection(packId);
    if(!connection)return null;
    const capacityReached=new Error('QuotaCell trial capacity reached');
    try{
      const result=await db.transaction(async tx=>{
        if(!await claimTurn(connection,packId,undefined,tx))throw capacityReached;
        const created=await createGuidedTrialStore(tx).createSession(packId,selfReported);
        const resource=await claimPreparedResource(created.sessionId,packId,created.accessToken,tx);
        const wallet=resource&&await readManagedWallet(resource.id,tx);
        const launchUrl=resource&&wallet?.pocket?quotaCellHandoffUrl(resource,wallet.pocket):null;
        if(!launchUrl)throw capacityReached;
        return created;
      });
      return await openSession(packId,result);
    }catch(error){if(error===capacityReached)return null;throw error;}
  }
  const created = await guidedTrialStore.createSession(packId, selfReported,account?.id);
  const loaded=await guidedTrialStore.loadSession(created.sessionId,created.accessToken);
  if(usesManagedPocket(packId,loaded?.definition.preparedResource?.applicationId)){
    const connection=await managedConnection();
    if(connection&&await claimTurn(connection,packId)){
      await claimPreparedResource(created.sessionId,packId,created.accessToken);
    }
  } else if (loaded?.definition.preparedResource?.assignOnStart) {
    await prepareResourceForSession(loaded,created.accessToken,await headers(),undefined,'start')
      .catch(() => console.warn('Automatic trial preparation could not complete.'));
  }
  return openSession(packId,created);
}

async function openSession(packId:string,created:Awaited<ReturnType<typeof guidedTrialStore.createSession>>) {
  const path = `/trials/rooms/${packId}/sessions/${created.sessionId}`;
  (await cookies()).set(GUIDED_TRIAL_ACCESS_COOKIE, created.accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' || Boolean(process.env.TRYCOVE_ROOM_PREVIEW_HOST),
    sameSite: 'strict',
    path,
    maxAge: GUIDED_TRIAL_ACCESS_MAX_AGE_SECONDS,
  });
  return {sessionId: created.sessionId, startedAt: created.startedAt.toISOString()};
}

async function managedConnection() {
 const secret=process.env.TRYCOVE_MANAGED_PREVIEW_THROTTLE_SECRET ?? process.env.TRYCOVE_CLAIM_THROTTLE_SECRET;
 const address=trialClaimConnection(await headers());
 return secret&&secret.length>=32&&(isIP(address)||address==='local-development')?{address,secret}:null;
}

async function startConnection(packId:string) {
 const connection=await managedConnection();
 return connection&&await trialStartAttemptAllowed(connection.address,packId,connection.secret)?connection:null;
}

function claimTurn({address,secret}:{address:string;secret:string},packId:string,limit=managedPocketClaimsPerConnection(),database:Pick<typeof db,'transaction'>=db) {
 return consumeTrialResourceClaim(address,packId,secret,database,undefined,limit);
}
