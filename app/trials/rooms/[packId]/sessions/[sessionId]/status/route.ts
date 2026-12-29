import {NextResponse} from 'next/server';
import {readPrivateTrial} from '@/lib/trials/private-trial-access';
import {trialOpen} from '@/lib/trials/wallet-lease';

/** Tells the browser that owns a trial whether it can be picked up again. */
export async function GET(_:Request,{params}:{params:Promise<{packId:string;sessionId:string}>}) {
  const {packId,sessionId}=await params;
  const loaded=await readPrivateTrial(packId,sessionId);
  if(!loaded)return NextResponse.json({error:'Trial unavailable.'},{status:404,headers:{'Cache-Control':'no-store'}});
  const {session,definition}=loaded.trial;
  const state=session.completedAt?'finished':!definition.preparedResource?'unfinished':await trialOpen(loaded.trial)?'open':'ended';
  return NextResponse.json({state},{headers:{'Cache-Control':'no-store'}});
}
