import {NextResponse} from 'next/server';
import {cookies} from 'next/headers';
import {and,eq} from 'drizzle-orm';
import {ClientPublicTestnet,SignerCkbPrivateKey} from '@ckb-ccc/core';
import {db} from '../../../../lib/db';
import {guidedTrialSessions,preparedResources} from '../../../../lib/schema';
import {tokenMatches} from '../../../../lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../../../lib/trials/room-auth';
import {trialSigningIdentity} from '../../../../lib/trials/managed-pocket-wallet';
import {fundedRoom,trialAccountAccess,controlledFunding} from '../../../../lib/trials/funded-admission';

export async function GET(request:Request) {
 const unavailable=()=>NextResponse.json({error:'Temporary wallet unavailable.'},{status:403});
 try {
  const query = new URL(request.url).searchParams;
  const packId = query.get('packId') ?? '';
  const sessionId = query.get('sessionId') ?? '';
  const resourceId = query.get('resourceId') ?? '';
  const token = (await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  const [session] = await db.select().from(guidedTrialSessions).where(and(
    eq(guidedTrialSessions.id,sessionId),eq(guidedTrialSessions.packId,packId),
  ));
  if (!session || session.completedAt || !token || !tokenMatches(token,session.accessTokenSha256,session.startedAt)) return unavailable();
  if(controlledFunding()&&(!fundedRoom(packId)||!await trialAccountAccess(sessionId,true)))return unavailable();
  const [resource] = await db.select().from(preparedResources).where(and(
    eq(preparedResources.id,resourceId),eq(preparedResources.assignedSessionId,sessionId),eq(preparedResources.kind,'identity'),
  ));
  if (!resource?.expiresAt || resource.expiresAt <= new Date()) return unavailable();
  const identity = await trialSigningIdentity(resource.id);
  if (!identity) return unavailable();
  const signer = new SignerCkbPrivateKey(new ClientPublicTestnet(),identity.privateKey);
  return NextResponse.json({address:await signer.getRecommendedAddress(),publicKey:await signer.getIdentity()},{headers:{'Cache-Control':'no-store'}});
 } catch {return unavailable();}
}
