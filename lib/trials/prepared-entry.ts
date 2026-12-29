import {isIP} from 'node:net';
import {db} from '../db';
import type {guidedTrialStore} from './guided-room-store';
import {managedPocketClaimsPerConnection,usesManagedPocket} from './managed-pocket-wallet';
import {playgroundApplication} from './playground-apps';
import {claimPreparedResource,getPreparedResource} from './prepared-resources';
import {consumeTrialResourceClaim,trialClaimConnection} from './resource-claim-throttle';
import {controlledFunding,fundedRoom,trialAccountAccess} from './funded-admission';
import {reserveRecoverableWallet} from './recoverable-wallet';
import {recoverableWalletProfile} from './recoverable-wallet-profile';
import {refusalText,StartRefused} from './start-refusal';

type LoadedTrial = NonNullable<Awaited<ReturnType<typeof guidedTrialStore.loadSession>>>;
const unavailable = 'No prepared test identity is available right now. Your trial session remains open.';

export async function prepareResourceForSession(loaded:LoadedTrial,token:string,incoming:Pick<Headers,'get'>,
  database=db,trigger:'start'|'request'='request') {
  const {id,packId,completedAt} = loaded.session;
  const config = loaded.definition.preparedResource;
  if (!config || completedAt || (trigger==='start' && !config.assignOnStart)) return unavailable;
  if(controlledFunding()&&(config.walletOnly||usesManagedPocket(packId,config.applicationId))&&
    (!fundedRoom(packId)||!await trialAccountAccess(id,true)))return unavailable;
  const recoverable=Boolean(recoverableWalletProfile(loaded.definition));
  if(recoverable&&!fundedRoom(packId))return unavailable;
  const existing = await getPreparedResource(id,packId,token,database);
  if (existing?.assigned) return '';
  if (existing?.pending) return '';
  if (!existing?.available || existing.expired) return unavailable;

  const ip = trialClaimConnection(incoming);
  if (!ip || (ip!=='local-development' && !isIP(ip))) return 'Test access could not verify this connection. Please retry shortly.';
  const application = playgroundApplication(config.applicationId ?? 'legacy');
  const managed = usesManagedPocket(packId,config.applicationId);
  const secret = (managed ? process.env.TRYCOVE_MANAGED_PREVIEW_THROTTLE_SECRET : undefined) ??
    application?.secret ?? process.env.TRYCOVE_CLAIM_THROTTLE_SECRET;
  if (!secret) return 'Test access is temporarily unavailable. Your trial session remains open.';
  const limit = managed ? managedPocketClaimsPerConnection() : recoverable ? 1 :
    existing.provision ? application?.provisionClaimLimit : undefined;
  if (!await consumeTrialResourceClaim(ip,packId,secret,database,undefined,limit)) {
    return 'Too many test access requests came from this connection. Please retry later; your trial session remains open.';
  }
  if(recoverable)return reserveRecoverableWallet(id,token,database).then(reserved=>reserved?'':unavailable,error=>{
    if(error instanceof StartRefused)return refusalText(error.refusal);
    throw error;
  });
  return await claimPreparedResource(id,packId,token,database) ? '' : unavailable;
}
