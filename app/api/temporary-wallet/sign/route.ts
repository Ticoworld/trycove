import {NextResponse} from 'next/server';
import {z} from 'zod';
import {db} from '../../../../lib/db';
import {guidedTrialSessions,preparedResources} from '../../../../lib/schema';
import {and,eq} from 'drizzle-orm';
import {tokenMatches} from '../../../../lib/trials/guided-room-store';
import {signTemporaryWalletTransaction} from '../../../../lib/trials/temporary-wallet';
import {configuredQuotaCellGrant} from '../../../../lib/trials/quotacell-wallet-grant';
import {trialSigningIdentity} from '../../../../lib/trials/managed-pocket-wallet';
import {ClientPublicTestnet,SignerCkbPrivateKey,Transaction} from '@ckb-ccc/core';
import {cookies} from 'next/headers';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../../../lib/trials/room-auth';
import {createHash,randomUUID} from 'node:crypto';
import {quotaCellApprovals,temporaryWalletRequests} from '../../../../lib/schema';
import {DefinitionSchema} from '../../../../lib/trials/room-definitions';
import {controlledFunding,fundedRoom,trialAccountAccess} from '../../../../lib/trials/funded-admission';
import {recoverableWalletForSigning} from '../../../../lib/trials/recoverable-wallet';
import {recoverableWalletProfile} from '../../../../lib/trials/recoverable-wallet-profile';
import {verifyCrowdCellCreation} from '../../../../lib/trials/crowdcell-campaign-policy';
import {checkPudge,PUDGE_RPC_URL} from '../../../../lib/trials/pudge-chain';

const requestSchema=z.object({packId:z.string().min(1).max(100),sessionId:z.string().min(16).max(40),sessionToken:z.string().min(0).max(200),resourceId:z.string().min(1).max(200),operation:z.enum(['sign','message']).default('sign'),transaction:z.record(z.string(),z.unknown()).optional(),message:z.unknown().optional()});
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
  const definition=DefinitionSchema.parse(JSON.parse(session.definitionSnapshot));
  const expectedTransfer=definition.preparedResource?.walletOnly ? definition.readiness?.expectedTransfer : undefined;
  const recoverable=recoverableWalletProfile(definition);
  const campaign=definition.preparedResource?.transactionPolicy==='crowdcell-create';
  if(((controlledFunding()||campaign)&&(!fundedRoom(body.packId)||!await trialAccountAccess(body.sessionId,recoverable?.admission!=='session')))||
    (campaign&&recoverable?.policy!=='crowdcell-create'))
   return NextResponse.json({error:'Temporary wallet access is unavailable.'},{status:403});
  const [resource]=await db.select().from(preparedResources).where(and(eq(preparedResources.id,body.resourceId),eq(preparedResources.assignedSessionId,body.sessionId),eq(preparedResources.kind,'identity')));
  if(!resource?.expiresAt||resource.expiresAt<=new Date())return NextResponse.json({error:'Temporary wallet access has expired.'},{status:403});
  const identity=recoverable?null:await trialSigningIdentity(resource.id);
  if(!identity&&!recoverable)return NextResponse.json({error:'Temporary wallet access is unavailable.'},{status:403});
  if(body.operation==='message'){
   if(!identity||identity.grant||expectedTransfer)return NextResponse.json({error:'This identity is limited to the prepared payment.'},{status:403});
   const signer=new SignerCkbPrivateKey(new ClientPublicTestnet(),identity.privateKey);
   return NextResponse.json({signature:await signer.signMessageRaw(String(body.message??''))});
  }
  if(!body.transaction)throw new Error('A transaction is required.');
  const unsigned=campaign?Transaction.from(body.transaction as never):null;
  const transactionDigest=digest(unsigned?unsigned.toHex():body.transaction),requestKey=digest([body.sessionId,resource.id,transactionDigest]);
  return await db.transaction(async tx=>{
   if(recoverable){
    const [current]=await tx.select().from(preparedResources).where(eq(preparedResources.id,resource.id)).for('update');
    if(!current?.expiresAt||current.expiresAt<=new Date()||current.retired)
      return NextResponse.json({error:'Temporary wallet access has expired.'},{status:403});
   }
   const signer=recoverable?await recoverableWalletForSigning(resource.id,tx):identity;
   if(!signer)return NextResponse.json({error:'Temporary wallet access is unavailable.'},{status:403});
   if(unsigned){
    const [approval]=await tx.select().from(quotaCellApprovals).where(and(eq(quotaCellApprovals.sessionId,body.sessionId),
      eq(quotaCellApprovals.kind,'payment'),eq(quotaCellApprovals.state,'approved'))).for('update');
    if(!approval||approval.unsignedTransaction!==unsigned.toHex())
      return NextResponse.json({error:'Approve this exact campaign transaction in Trycove first.'},{status:403});
   }
   // PostgreSQL serializes against either unique constraint. An invocation
   // lost before commit publishes no signature and leaves no reservation.
   const [reservation]=await tx.insert(temporaryWalletRequests).values({id:randomUUID(),resourceId:resource.id,sessionId:body.sessionId,requestKey,transactionDigest,state:'signing'})
    .onConflictDoNothing().returning({id:temporaryWalletRequests.id});
   if(!reservation){
    const [existing]=await tx.select().from(temporaryWalletRequests).where(eq(temporaryWalletRequests.requestKey,requestKey));
    if(existing?.state==='completed'&&existing.signedTransaction)
     return NextResponse.json({transaction:JSON.parse(existing.signedTransaction),replayed:true});
    return NextResponse.json({error:'This session already has a reserved or rejected signing request.'},{status:409});
   }
   let serialized:string;
   try{
    const signed=unsigned?await signCampaign(unsigned,signer.privateKey,resource.expiresAt!):
      await signTemporaryWalletTransaction({resourceId:resource.id,privateKey:signer.privateKey,transaction:body.transaction as never,expectedTransfer,quotaCellGrant:expectedTransfer?undefined:identity?.grant??configuredQuotaCellGrant(resource.id),policy:{expiresAt:resource.expiresAt!,maxSpendShannons:sessionSpendLimit(),maxFeeShannons:1_000_000n}});
    serialized=JSON.stringify(signed,(_,v)=>typeof v==='bigint'?`0x${v.toString(16)}`:v);
   }catch(error){
    if (expectedTransfer||campaign) await tx.delete(temporaryWalletRequests).where(eq(temporaryWalletRequests.id,reservation.id));
    else await tx.update(temporaryWalletRequests).set({state:'rejected',completedAt:new Date()}).where(eq(temporaryWalletRequests.id,reservation.id));
    return NextResponse.json({error:error instanceof Error?error.message:'Temporary wallet signing failed.'},{status:400});
   }
   await tx.update(temporaryWalletRequests).set({state:'completed',signedTransaction:serialized,completedAt:new Date()}).where(eq(temporaryWalletRequests.id,reservation.id));
   return NextResponse.json({transaction:JSON.parse(serialized)});
  });
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Temporary wallet signing failed.'},{status:400});}
}

async function signCampaign(unsigned:Transaction,privateKey:`0x${string}`,expiresAt:Date) {
  await checkPudge();
  const client=new ClientPublicTestnet({url:PUDGE_RPC_URL,fallbacks:[]});
  const signer=new SignerCkbPrivateKey(client,privateKey);
  const owner=await signer.getRecommendedAddressObj();
  await verifyCrowdCellCreation(client,unsigned,owner.script);
  const signed=await signer.signOnlyTransaction(unsigned.clone());
  if(signed.hash()!==unsigned.hash())throw new Error('Campaign transaction changed during signing.');
  await client.estimateCycles(signed);
  if(expiresAt<=new Date())throw new Error('Temporary wallet access has expired.');
  return signed;
}
