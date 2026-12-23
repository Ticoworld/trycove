'use server';

import {readPrivateTrial} from '@/lib/trials/private-trial-access';

import {Transaction} from '@ckb-ccc/core';
import {and,eq} from 'drizzle-orm';
import {db} from '../../../../../../lib/db';
import {preparedResources,temporaryWalletRequests} from '../../../../../../lib/schema';
import {inspectPudgeTransaction,txHash} from '../../../../../../lib/trials/pudge-chain';
import {isPudgeTrial} from '../../../../../../lib/trials/room-definitions';

type Result = {message:string; hash?:string; expectedAction?:string};

export async function checkSessionTransaction(packId:string,sessionId:string,_:Result|null,form:FormData):Promise<Result> {
  const session=(await readPrivateTrial(packId,sessionId))?.trial;
  if (!session || !isPudgeTrial(session.definition)) return {message:'Pudge verification is unavailable for this session.'};
  try {
    let hash:string;
    if (session.definition.preparedResource?.walletOnly) {
      const [request]=await db.select({signedTransaction:temporaryWalletRequests.signedTransaction})
        .from(temporaryWalletRequests).innerJoin(preparedResources,eq(temporaryWalletRequests.resourceId,preparedResources.id))
        .where(and(eq(temporaryWalletRequests.sessionId,sessionId),eq(preparedResources.assignedSessionId,sessionId),
          eq(preparedResources.packId,packId),eq(temporaryWalletRequests.state,'completed')));
      if (!request?.signedTransaction) return {message:'No payment has been signed for your prepared session yet.'};
      hash=Transaction.from(JSON.parse(request.signedTransaction)).hash();
    } else {
      const parsed=txHash.safeParse(form.get('hash'));
      if (!parsed.success) return {message:'Enter a complete transaction hash.'};
      hash=parsed.data;
    }
    const result=await inspectPudgeTransaction(hash,session.definition.readiness?.expectedTransfer);
    const {status,confirmations}=result;
    const expectedAction='expectedAction' in result?result.expectedAction:undefined;
    return {hash,expectedAction,message:status==='committed'
      ? `Committed on Pudge with ${confirmations} confirmations.`
      : status==='unknown'?'No matching transaction returned by the Pudge node.'
      : `The Pudge node reports ${status}.`};
  } catch {
    return {message:'The Pudge node did not return a usable result. Try again shortly.'};
  }
}
