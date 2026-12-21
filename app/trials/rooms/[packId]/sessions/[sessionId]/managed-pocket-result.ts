'use server';

import {Address,ClientPublicTestnet,Script,Transaction} from '@ckb-ccc/core';
import {and,eq} from 'drizzle-orm';
import {cookies} from 'next/headers';
import {db} from '../../../../../../lib/db';
import {preparedResources,temporaryWalletRequests} from '../../../../../../lib/schema';
import {guidedTrialStore} from '../../../../../../lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../../../../../lib/trials/room-auth';
import {readManagedWallet,usesManagedPocket} from '../../../../../../lib/trials/managed-pocket-wallet';
import {inspectPudgeTransaction} from '../../../../../../lib/trials/pudge-chain';

export async function checkManagedPocketResult(packId:string,sessionId:string,_previous:string,_form:FormData) {
 const token=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
 const loaded=token ? await guidedTrialStore.loadSession(sessionId,token) : null;
 if(loaded?.session.packId!==packId || !usesManagedPocket(packId,loaded.definition.preparedResource?.applicationId))
  return 'Open your private trial session to verify this payment.';
 const [resource]=await db.select().from(preparedResources).where(and(
  eq(preparedResources.assignedSessionId,sessionId),eq(preparedResources.packId,packId),
 ));
 const wallet=resource && await readManagedWallet(resource.id);
 if(!resource || !wallet?.recipient)return 'This session has no prepared Pocket.';
 const [request]=await db.select().from(temporaryWalletRequests).where(and(
  eq(temporaryWalletRequests.resourceId,resource.id),eq(temporaryWalletRequests.sessionId,sessionId),
  eq(temporaryWalletRequests.state,'completed'),
 ));
 if(!request?.signedTransaction)return 'No payment has been signed for this session.';
 try {
  const tx=Transaction.from(JSON.parse(request.signedTransaction));
  const payout=tx.outputs[2];
  if (payout?.lock.args!==wallet.recipient || payout.capacity!==6_100_000_000n) return 'Signed payment did not match this session.';
  const address=Address.from({prefix:'ckt',script:Script.from(payout.lock)}).toString();
  const receipt=await inspectPudgeTransaction(tx.hash(),{address,shannons:'6100000000'});
  if(receipt.status!=='committed')return 'Pudge has not confirmed this payment yet. Check again after broadcasting.';
  if(receipt.expectedAction!=='matched')return 'The committed payment did not match the prepared Pocket.';
  return 'Verified 61 CKB on Pudge · '+receipt.confirmations+' confirmations · '+tx.hash();
 } catch {return 'Pudge verification is temporarily unavailable. The signed payment is still saved.';}
}
