'use server';

import {cookies} from 'next/headers';
import {inspectPudgeTransaction,txHash} from '../../../../../../lib/trials/pudge-chain';
import {isPudgeTrial} from '../../../../../../lib/trials/room-definitions';
import {guidedTrialStore} from '../../../../../../lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../../../../../lib/trials/room-auth';

type Result = {message:string; hash?:string; expectedAction?:string};

export async function checkSessionTransaction(packId:string,sessionId:string,_:Result|null,form:FormData):Promise<Result> {
  const parsed=txHash.safeParse(form.get('hash'));
  if (!parsed.success) return {message:'Enter a complete transaction hash.'};
  const token=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  const session=token ? await guidedTrialStore.loadSession(sessionId,token) : null;
  if (!session || session.session.packId!==packId || !isPudgeTrial(session.definition)) return {message:'Pudge verification is unavailable for this session.'};
  try {
    const result=await inspectPudgeTransaction(parsed.data,session.definition.readiness?.expectedTransfer);
    const {status,confirmations}=result;
    const expectedAction='expectedAction' in result?result.expectedAction:undefined;
    return {hash:parsed.data,expectedAction,message:status==='committed'
      ? `Committed on Pudge with ${confirmations} confirmations.`
      : status==='unknown'?'No matching transaction returned by the Pudge node.'
      : `The Pudge node reports ${status}.`};
  } catch {
    return {message:'The Pudge node did not return a usable result. Try again shortly.'};
  }
}
