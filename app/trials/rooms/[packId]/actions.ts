'use server';

import {createHmac} from 'node:crypto';
import {cookies,headers} from 'next/headers';
import {isIP} from 'node:net';
import {createGuidedTrialStore,guidedTrialStore} from '../../../../lib/trials/guided-room-store';
import {db} from '../../../../lib/db';
import {GUIDED_TRIAL_ACCESS_COOKIE, GUIDED_TRIAL_ACCESS_MAX_AGE_SECONDS} from '../../../../lib/trials/room-auth';
import {managedPocketClaimsPerConnection,usesManagedPocket} from '../../../../lib/trials/managed-pocket-wallet';
import {claimPreparedResource} from '../../../../lib/trials/prepared-resources';
import {minutesUntil,nextUtcDay,StartRefused,type StartRefusal} from '../../../../lib/trials/start-refusal';
import {preparedResources} from '../../../../lib/schema';
import {eq} from 'drizzle-orm';
import {consumeTrialResourceClaim,trialClaimConnection,trialStartAttemptAllowed,trialTurnReturnsAt} from '../../../../lib/trials/resource-claim-throttle';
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

type Started={sessionId:string;startedAt:string};

/** `startKey` is a secret this browser keeps until a start succeeds, so a lost reply can be asked for again. */
export async function startGuidedTrial(packId: string, selfReported: boolean, previewCode = '', startKey = ''):Promise<Started|{refused:StartRefusal}|null> {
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
    const connection=await managedConnection();
    if(!connection)return {refused:{reason:'paused'}};
    if(!await trialStartAttemptAllowed(connection.address,packId,connection.secret))return {refused:{reason:'hurry'}};
    const {live,credentials}=await earlierStart(connection.secret,packId,startKey);
    if(live)return await openSession(packId,live);
    try{
      const created=await db.transaction(async tx=>{
        // Taken with the wallet: a refusal rolls the connection's turn back too.
        if(!await claimTurn(connection,packId,1,tx))throw new StartRefused({reason:'turn'});
        const session=await createGuidedTrialStore(tx).createSession(packId,selfReported,undefined,credentials);
        if(!await reserveRecoverableWallet(session.sessionId,session.accessToken,tx))throw new StartRefused({reason:'paused'});
        return session;
      });
      return await openSession(packId,created);
    }catch(error){
      if(error instanceof PudgeCapacityUnavailable)return {refused:error.limit==='day'?
        {reason:'day',opensAt:nextUtcDay().toISOString()}:{reason:'returning',waitMinutes:30}};
      return refusedStart(error,connection,packId,startKey);
    }
  }
  const account=restricted ? await (recoverable?authenticatedUser():fundedParticipant()) : null;
  if(restricted&&!account)return null;
  if(!publicEntry&&!recoverable&&(restricted||packId===process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK)&&
    !validEnrollmentCode(fundedEnrollmentCode(packId),previewCode))return null;
  if(publicEntry){
    const connection=await managedConnection();
    if(!connection)return {refused:{reason:'paused'}};
    if(!await trialStartAttemptAllowed(connection.address,packId,connection.secret))return {refused:{reason:'hurry'}};
    const {live,credentials}=await earlierStart(connection.secret,packId,startKey);
    if(live)return await openSession(packId,live);
    try{
      const result=await db.transaction(async tx=>{
        if(!await claimTurn(connection,packId,undefined,tx))throw new StartRefused({reason:'turn'});
        const created=await createGuidedTrialStore(tx).createSession(packId,selfReported,undefined,credentials);
        const resource=await claimPreparedResource(created.sessionId,packId,created.accessToken,tx);
        const wallet=resource&&await readManagedWallet(resource.id,tx);
        const launchUrl=resource&&wallet?.pocket?quotaCellHandoffUrl(resource,wallet.pocket):null;
        if(!launchUrl)throw new StartRefused({reason:'full'});
        return created;
      });
      return await openSession(packId,result);
    }catch(error){return refusedStart(error,connection,packId,startKey);}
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

type Connection={address:string;secret:string};

/** The same browser asking again gets the same session, so a reply lost on a bad network costs nobody a place. */
function startCredentials(secret:string,packId:string,startKey:string) {
  if(!/^[A-Za-z0-9_-]{43}$/.test(startKey))return undefined;
  const derive=(use:string)=>createHmac('sha256',secret).update(`trial-start\n${use}\n${packId}\n${startKey}`).digest('base64url');
  return {sessionId:derive('id').slice(0,24),accessToken:derive('token')};
}

/** The session this key already started, or the credentials to start one with. A key whose session is over is ignored. */
async function earlierStart(secret:string,packId:string,startKey:string) {
  const credentials=startCredentials(secret,packId,startKey);
  const loaded=credentials&&await guidedTrialStore.loadSession(credentials.sessionId,credentials.accessToken);
  if(!loaded)return {credentials};
  const [resource]=await db.select().from(preparedResources).where(eq(preparedResources.assignedSessionId,credentials.sessionId));
  const open=!loaded.session.completedAt&&resource&&!resource.retired&&resource.expiresAt&&resource.expiresAt>new Date();
  return {live:open?{...credentials,startedAt:loaded.session.startedAt}:undefined};
}

async function refusedStart(error:unknown,{address,secret}:Connection,packId:string,startKey:string) {
  if(!(error instanceof StartRefused))throw error;
  const {refusal}=error;
  if(refusal.reason!=='turn')return {refused:refusal};
  // The turn may have gone to this browser's own earlier tap, still being answered when it asked again.
  const {live}=await earlierStart(secret,packId,startKey);
  if(live)return await openSession(packId,live);
  const back=await trialTurnReturnsAt(address,packId,secret);
  return {refused:back?{...refusal,waitMinutes:minutesUntil(back)}:refusal};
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

function claimTurn({address,secret}:Connection,packId:string,limit=managedPocketClaimsPerConnection(),database:Pick<typeof db,'transaction'>=db) {
 return consumeTrialResourceClaim(address,packId,secret,database,undefined,limit);
}
