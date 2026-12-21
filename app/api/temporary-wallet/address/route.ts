import {NextResponse} from 'next/server';
import {cookies} from 'next/headers';
import {and,eq} from 'drizzle-orm';
import {ClientPublicTestnet,SignerCkbPrivateKey} from '@ckb-ccc/core';
import {db} from '../../../../lib/db';
import {guidedTrialSessions,preparedResources} from '../../../../lib/schema';
import {tokenMatches} from '../../../../lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../../../lib/trials/room-auth';

function keyFor(id:string){try{const value=JSON.parse(process.env.TRYCOVE_TEMPORARY_WALLET_KEYS??'{}');const key=value?.[id];return typeof key==='string'&&/^0x[0-9a-f]{64}$/i.test(key)?key as `0x${string}`:null}catch{return null}}
export async function GET(request:Request){try{const url=new URL(request.url);const packId=url.searchParams.get('packId')??'',sessionId=url.searchParams.get('sessionId')??'',resourceId=url.searchParams.get('resourceId')??'';const token=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;const [session]=await db.select().from(guidedTrialSessions).where(and(eq(guidedTrialSessions.id,sessionId),eq(guidedTrialSessions.packId,packId)));const [resource]=await db.select().from(preparedResources).where(and(eq(preparedResources.id,resourceId),eq(preparedResources.assignedSessionId,sessionId),eq(preparedResources.kind,'identity')));const key=resource&&keyFor(resource.id);if(!session||session.completedAt||!tokenMatches(token??'',session.accessTokenSha256,session.startedAt)||!resource||!resource.expiresAt||resource.expiresAt<=new Date()||!key)return NextResponse.json({error:'Temporary wallet unavailable.'},{status:403});const signer=new SignerCkbPrivateKey(new ClientPublicTestnet(),key);return NextResponse.json({address:await signer.getRecommendedAddress(),publicKey:await signer.getIdentity()});}catch{return NextResponse.json({error:'Temporary wallet unavailable.'},{status:403})}}
