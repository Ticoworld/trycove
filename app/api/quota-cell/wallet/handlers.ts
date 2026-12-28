import {Address,ClientPublicTestnet,Script,SignerCkbPrivateKey,Transaction} from '@ckb-ccc/core';
import {and,eq,isNull} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {db} from '../../../../lib/db';
import {guidedTrialSessions,preparedResources,quotaCellApprovals,temporaryWalletRequests} from '../../../../lib/schema';
import {matchesQuotaCellCapability,publicQuotaCell,quotaCellReceiverOrigin} from '../../../../lib/trials/public-quota-cell';
import {readPrivateTrial} from '../../../../lib/trials/private-trial-access';
import {readManagedWallet,trialSigningIdentity} from '../../../../lib/trials/managed-pocket-wallet';
import {signTemporaryWalletTransaction} from '../../../../lib/trials/temporary-wallet';
import {inspectPudgeTransaction} from '../../../../lib/trials/pudge-chain';

const sessionId=z.string().regex(/^[A-Za-z0-9_-]{16,40}$/);
const kind=z.enum(['connect','payment']);
const requestBody=z.object({
 sessionId,kind,transaction:z.string().regex(/^0x(?:[0-9a-f]{2})+$/).max(65536).optional(),
});
const roomBody=z.object({
 sessionId,packId:z.string().min(1).max(100),kind,decision:z.enum(['approved','rejected']),
});
const headersFor=(origin?:string)=>({
 'Cache-Control':'no-store','Vary':'Origin',
 ...(origin?{'Access-Control-Allow-Origin':origin}:{}),
});
const json=(data:unknown,status=200,origin?:string)=>Response.json(data,{status,headers:headersFor(origin)});

async function readBody(request:Request) {
 const reader=request.body?.getReader();
 if(!reader)throw new Error('Missing body');
 let size=0;
 const chunks:Uint8Array[]=[];
 try {
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.length;
   if(size>70000){await reader.cancel();throw new Error('Body too large');}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

async function activeResource(id:string) {
 const [row]=await db.select({resource:preparedResources}).from(preparedResources)
  .innerJoin(guidedTrialSessions,and(eq(guidedTrialSessions.id,preparedResources.assignedSessionId),
   eq(guidedTrialSessions.packId,preparedResources.packId)))
  .where(and(eq(guidedTrialSessions.id,id),isNull(guidedTrialSessions.completedAt)));
 const resource=row?.resource;
 return resource?.expiresAt&&resource.expiresAt>new Date()&&publicQuotaCell(resource.packId)?resource:null;
}

export function receiverOptions(request:Request) {
 const origin=request.headers.get('origin');
 if(!origin||origin!==quotaCellReceiverOrigin())return json({},403);
 return new Response(null,{status:204,headers:{...headersFor(origin),
  'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'authorization, content-type'}});
}

async function roomState(packId:string,id:string,includeReceipt:boolean) {
 if(!publicQuotaCell(packId)||!await readPrivateTrial(packId,id))return json({},403);
 const records=await db.select({kind:quotaCellApprovals.kind,state:quotaCellApprovals.state,
  hash:quotaCellApprovals.hash,confirmedAt:quotaCellApprovals.confirmedAt})
  .from(quotaCellApprovals).where(eq(quotaCellApprovals.sessionId,id));
 const approvals=records.map(({kind,state})=>({kind,state}));
 if(!includeReceipt)return json({approvals});
 const recorded=records.find(row=>row.kind==='payment'&&row.confirmedAt);
 if(recorded?.hash)return json({approvals,receipt:{hash:recorded.hash,confirmed:true}});
 const [signed]=await db.select().from(temporaryWalletRequests).where(and(
  eq(temporaryWalletRequests.sessionId,id),eq(temporaryWalletRequests.state,'completed')));
 if(!signed?.signedTransaction)return json({approvals});
 const tx=Transaction.from(JSON.parse(signed.signedTransaction));
 const payout=tx.outputs[2];
 const wallet=await readManagedWallet(signed.resourceId);
 if(!wallet?.recipient||payout?.capacity!==6100000000n||payout.lock.args!==wallet.recipient)return json({approvals});
 const hash=tx.hash();
 const address=Address.from({prefix:'ckt',script:Script.from(payout.lock)}).toString();
 const receipt=await inspectPudgeTransaction(hash,{address,shannons:'6100000000'}).catch(()=>null);
 const confirmed=receipt?.status==='committed'&&receipt.expectedAction==='matched';
 if(confirmed)await db.update(quotaCellApprovals).set({confirmedAt:new Date()}).where(and(
  eq(quotaCellApprovals.sessionId,id),eq(quotaCellApprovals.kind,'payment'),eq(quotaCellApprovals.hash,hash),
  eq(quotaCellApprovals.state,'approved'),isNull(quotaCellApprovals.confirmedAt)));
 return json({approvals,receipt:{hash,confirmed}});
}

export async function readApprovalRoom(request:Request) {
 try {
  const query=new URL(request.url).searchParams;
  return await roomState(query.get('packId')??'',sessionId.parse(query.get('sessionId')),query.get('receipt')==='1');
 }catch{return json({},400);}
}

async function receiverRequest(request:Request,origin:string) {
 const capability=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
 if(!capability)return json({},403,origin);
 const body=requestBody.parse(await readBody(request));
 const resource=await activeResource(body.sessionId);
 if(!resource||!matchesQuotaCellCapability(resource,origin,capability))
  return json({},403,origin);
 const identity=await trialSigningIdentity(resource.id);
 if(!identity?.grant)return json({},403,origin);
 const where=and(eq(quotaCellApprovals.sessionId,body.sessionId),eq(quotaCellApprovals.kind,body.kind));
 const [connection]=await db.select().from(quotaCellApprovals).where(and(
  eq(quotaCellApprovals.sessionId,body.sessionId),eq(quotaCellApprovals.kind,'connect')));
 if(body.kind==='connect'){
  if(!connection)await db.insert(quotaCellApprovals).values({sessionId:body.sessionId,kind:'connect'}).onConflictDoNothing();
  if(connection?.state!=='approved')return json({state:connection?.state??'pending'},200,origin);
  const signer=new SignerCkbPrivateKey(new ClientPublicTestnet(),identity.privateKey);
  return json({state:'approved',address:await signer.getRecommendedAddress(),publicKey:await signer.getIdentity()},200,origin);
 }
 if(connection?.state!=='approved'||!body.transaction)return json({},403,origin);
 const tx=Transaction.fromBytes(body.transaction);
 const hash=tx.hash();
 const payout=tx.outputs[2];
 if(tx.outputs.length!==4||payout?.capacity!==6100000000n||payout.lock.args!==identity.grant.recipient||
  tx.outputs[1]?.lock.args!==identity.grant.pocket)return json({},400,origin);
 let [approval]=await db.select().from(quotaCellApprovals).where(where);
 if(!approval){
  await db.insert(quotaCellApprovals).values({sessionId:body.sessionId,kind:'payment',hash,
   unsignedTransaction:tx.toHex()}).onConflictDoNothing();
  [approval]=await db.select().from(quotaCellApprovals).where(where);
 }
 if(approval?.hash!==hash||approval.unsignedTransaction!==tx.toHex())return json({},409,origin);
 if(approval.state!=='approved')return json({state:approval.state},200,origin);

 return db.transaction(async database=>{
  const [locked]=await database.select().from(preparedResources).where(eq(preparedResources.id,resource.id)).for('update');
  if(!locked?.expiresAt||locked.expiresAt<=new Date()||locked.assignedSessionId!==body.sessionId)return json({},403,origin);
  const [existing]=await database.select().from(temporaryWalletRequests)
   .where(eq(temporaryWalletRequests.sessionId,body.sessionId));
  if(existing){
   if(existing.transactionDigest!==hash||existing.state!=='completed'||!existing.signedTransaction)return json({},409,origin);
   return json({state:'approved',transaction:Transaction.from(JSON.parse(existing.signedTransaction)).toHex()},200,origin);
  }
  const signed=await signTemporaryWalletTransaction({resourceId:resource.id,privateKey:identity.privateKey,
   transaction:tx,quotaCellGrant:identity.grant,
   policy:{expiresAt:locked.expiresAt,maxSpendShannons:6100000000n,maxFeeShannons:1_000_000n}});
  await database.insert(temporaryWalletRequests).values({id:randomUUID(),sessionId:body.sessionId,
   resourceId:resource.id,transactionDigest:hash,requestKey:hash,state:'completed',completedAt:new Date(),
   signedTransaction:JSON.stringify(signed,(_,v)=>typeof v==='bigint'?'0x'+v.toString(16):v)});
  return json({state:'approved',transaction:signed.toHex()},200,origin);
 });
}

export async function postReceiverRequest(request:Request) {
 const origin=request.headers.get('origin')??'';
 if(!origin||origin!==quotaCellReceiverOrigin())return json({},403);
 try{return await receiverRequest(request,origin);}catch{return json({},400,origin);}
}

export async function decideApproval(request:Request) {
 const origin=request.headers.get('origin')??'';
 try{
  // The browser's origin can differ from Next's internal URL behind a proxy.
  if(!origin||(request.headers.get('sec-fetch-site')!=='same-origin'&&origin!==new URL(request.url).origin))
   return json({},403);
  const body=roomBody.parse(await readBody(request));
  const resource=await activeResource(body.sessionId);
  if(resource?.packId!==body.packId||!await readPrivateTrial(body.packId,body.sessionId))return json({},403);
  const changed=await db.update(quotaCellApprovals).set({state:body.decision}).where(and(
   eq(quotaCellApprovals.sessionId,body.sessionId),eq(quotaCellApprovals.kind,body.kind),
   eq(quotaCellApprovals.state,'pending'))).returning({kind:quotaCellApprovals.kind});
  return json({},changed.length===1?200:409);
 }catch{return json({},400);}
}
