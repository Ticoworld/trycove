import {fundedRoom} from './funded-admission';
import {publicQuotaCell} from './public-quota-cell';
import {recoverableWalletProfile} from './recoverable-wallet-profile';
import type {GuidedTrialDefinition} from './room-definitions';

/** What stands between a visitor and Start: nothing, an account, an invited account, or a trial that can't run now. */
export type TrialEntry='open'|'sign-in'|'invited'|'closed';

/** The one answer that the trials list, the home page and the room itself all show. */
export function trialEntry(definition:GuidedTrialDefinition):TrialEntry {
  if(definition.readiness?.availability==='unavailable')return 'closed';
  if(publicQuotaCell(definition.id))return 'open';
  const funded=fundedRoom(definition.id);
  const recoverable=funded?recoverableWalletProfile(definition):null;
  if(definition.preparedResource?.transactionPolicy&&!recoverable)return 'closed';
  if(!funded||recoverable?.admission==='session')return 'open';
  return recoverable?'sign-in':'invited';
}
