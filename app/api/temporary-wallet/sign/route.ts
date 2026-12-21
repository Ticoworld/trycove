import {NextResponse} from 'next/server';
import {z} from 'zod';
import {db} from '../../../../lib/db';
import {guidedTrialSessions,preparedResources} from '../../../../lib/schema';
import {and,eq} from 'drizzle-orm';
import {tokenMatches} from '../../../../lib/trials/guided-room-store';
import {signTemporaryWalletTransaction} from '../../../../lib/trials/temporary-wallet';
import {ClientPublicTestnet,SignerCkbPrivateKey} from '@ckb-ccc/core';
import {cookies} from 'next/headers';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../../../lib/trials/room-auth';
import {createHash,randomUUID} from 'node:crypto';
import {temporaryWalletRequests} from '../../../../lib/schema';

const requestSchema=z.object({packId:z.string().min(1).max(100),sessionId:z.string().min(16).max(40),sessionToken:z.string().min(0).max(200),resourceId:z.string().min(1).max(200),operation:z.enum(['sign','message']).default('sign'),transaction:z.record(z.string(),z.unknown()).optional(),message:z.unknown().optional()});
function keyFor(resourceId:string){try{const value=JSON.parse(process.env.TRYCOVE_TEMPORARY_WALLET_KEYS??'{}');const key=value?.[resourceId];return typeof key==='string'&&/^0x[0-9a-f]{64}$/i.test(key)?key as `0x${string}`:null}catch{return null}}
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value,(_,v)=>typeof v==='bigint'?`0x${v.toString(16)}`:v)).digest('hex');
function sessionSpendLimit(){
 const configured=Number(process.env.TRYCOVE_TEMPORARY_WALLET_MAX_CKB??'61');
 const ckb=Number.isFinite(configured)?Math.min(61,Math.max(1,Math.floor(configured))):61;
 return BigInt(ckb)*100_000_000n;
}
export async function POST(request:Request){
 try{
  const body=requestSchema.parse(await request.json());
  const cookie=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  const [session]=await db.select().from(guidedTrialSessions).where(and(eq(guidedTrialSessions.id,body.sessionId),eq(guidedTrialSessions.packId,body.packId)));
  // The access cookie is the session boundary. A token in a JSON body is
  // observable in browser tooling, logs and replayed requests, so it must not
  // be accepted as an alternative bearer credential.
  if(!session||session.completedAt||!cookie||!tokenMatches(cookie,session.accessTokenSha256,session.startedAt))return NextResponse.json({error:'Temporary wallet access is unavailable.'},{status:403});
  const [resource]=await db.select().from(preparedResources).where(and(eq(preparedResources.id,body.resourceId),eq(preparedResources.assignedSessionId,body.sessionId),eq(preparedResources.kind,'identity')));
  const key=resource&&keyFor(resource.id);
  if(!resource||!key||!resource.expiresAt||resource.expiresAt<=new Date())return NextResponse.json({error:'Temporary wallet access has expired.'},{status:403});
  if(body.operation==='message'){const signer=new SignerCkbPrivateKey(new ClientPublicTestnet(),key);return NextResponse.json({signature:await signer.signMessageRaw(String(body.message??''))});}
  if(!body.transaction)throw new Error('A transaction is required.');
  const transactionDigest=digest(body.transaction),requestKey=digest([body.sessionId,resource.id,transactionDigest]);
  const priorSessionRequests=await db.select({id:temporaryWalletRequests.id,state:temporaryWalletRequests.state}).from(temporaryWalletRequests).where(eq(temporaryWalletRequests.sessionId,body.sessionId));
  if(priorSessionRequests.some(row=>row.state==='completed'||row.state==='signing'))return NextResponse.json({error:'The temporary wallet allowance has already been reserved for this session.'},{status:409});
  const [existing]=await db.select().from(temporaryWalletRequests).where(eq(temporaryWalletRequests.requestKey,requestKey));
  if(existing){if(existing.state==='completed'&&existing.signedTransaction)return NextResponse.json({transaction:JSON.parse(existing.signedTransaction),replayed:true});return NextResponse.json({error:'A matching signing request is already in progress or was rejected.'},{status:409});}
  try {
    await db.insert(temporaryWalletRequests).values({id:randomUUID(),resourceId:resource.id,sessionId:body.sessionId,requestKey,transactionDigest,state:'signing'});
  } catch {
    return NextResponse.json({error:'A signing request is already reserved for this session.'},{status:409});
  }
  try {
    const signed=await signTemporaryWalletTransaction({resourceId:resource.id,privateKey:key,transaction:body.transaction as never,policy:{expiresAt:resource.expiresAt,maxSpendShannons:sessionSpendLimit(),maxFeeShannons:1_000_000n}});
    const serialized=JSON.stringify(signed,(_,v)=>typeof v==='bigint'?`0x${v.toString(16)}`:v);
    await db.update(temporaryWalletRequests).set({state:'completed',signedTransaction:serialized,completedAt:new Date()}).where(eq(temporaryWalletRequests.requestKey,requestKey));
    return NextResponse.json({transaction:signed});
  } catch(error) {
    await db.update(temporaryWalletRequests).set({state:'rejected',completedAt:new Date()}).where(eq(temporaryWalletRequests.requestKey,requestKey));
    throw error;
  }
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Temporary wallet signing failed.'},{status:400});}
}
