import {eq} from 'drizzle-orm';
import {NextResponse} from 'next/server';
import {db} from '@/lib/db';
import {preparedResources} from '@/lib/schema';
import {readPrivateTrial} from '@/lib/trials/private-trial-access';

/** Tells the browser that owns a trial whether it can be picked up again. */
export async function GET(_:Request,{params}:{params:Promise<{packId:string;sessionId:string}>}) {
  const {packId,sessionId}=await params;
  const loaded=await readPrivateTrial(packId,sessionId);
  if(!loaded)return NextResponse.json({error:'Trial unavailable.'},{status:404,headers:{'Cache-Control':'no-store'}});
  const {session,definition}=loaded.trial;
  const [resource]=await db.select().from(preparedResources).where(eq(preparedResources.assignedSessionId,sessionId));
  const live=Boolean(resource&&!resource.retired&&resource.expiresAt&&resource.expiresAt>new Date());
  const state=session.completedAt?'finished':!definition.preparedResource?'unfinished':live?'open':'ended';
  return NextResponse.json({state},{headers:{'Cache-Control':'no-store'}});
}
