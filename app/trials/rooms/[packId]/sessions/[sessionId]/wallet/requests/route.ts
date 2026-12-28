import {Address,ClientPublicTestnet,Transaction} from '@ckb-ccc/core';
import {and,eq} from 'drizzle-orm';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {db} from '@/lib/db';
import {preparedResources,pudgeAllocations,quotaCellApprovals,recoverableTrialWallets,temporaryWalletRequests} from '@/lib/schema';
import {crowdCellCampaignId,inspectCrowdCellCreation} from '@/lib/trials/crowdcell-campaign-policy';
import {fundedRoom} from '@/lib/trials/funded-admission';
import {readPrivateTrial} from '@/lib/trials/private-trial-access';
import {inspectPudgeTransaction,PUDGE_RPC_URL,txHash} from '@/lib/trials/pudge-chain';
import {recoverableWalletProfile} from '@/lib/trials/recoverable-wallet-profile';
import {openManagedWallet} from '@/lib/trials/managed-pocket-wallet';
import {POST as signTemporaryWallet} from '@/app/api/temporary-wallet/sign/route';

type Context={params:Promise<{packId:string;sessionId:string}>};
const paymentHex=z.string().max(24000).regex(/^0x(?:[a-f0-9]{2})+$/);
const operation=z.discriminatedUnion('action',[
  z.object({action:z.literal('connect')}),
  z.object({action:z.literal('payment'),transaction:paymentHex}),
  z.object({action:z.literal('decide'),kind:z.enum(['connect','payment']),hash:txHash.nullable(),approve:z.boolean()}),
  z.object({action:z.literal('export-creator')}),
  z.object({action:z.literal('resume-payment'),hash:txHash}),
]);
const response=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});
const unavailable=()=>response({error:'Trial wallet unavailable.'},403);
const client=new ClientPublicTestnet({url:PUDGE_RPC_URL,fallbacks:[]});

async function context(params:Context['params']){
  const {packId,sessionId}=await params;
  const loaded=await readPrivateTrial(packId,sessionId);
  if(!loaded||!fundedRoom(packId)||recoverableWalletProfile(loaded.trial.definition)?.policy!=='crowdcell-create')return null;
  const [record]=await db.select({resource:preparedResources,allocation:pudgeAllocations,accounting:recoverableTrialWallets.campaignAccounting}).from(preparedResources)
    .innerJoin(pudgeAllocations,eq(pudgeAllocations.sessionId,preparedResources.assignedSessionId))
    .innerJoin(recoverableTrialWallets,eq(recoverableTrialWallets.resourceId,preparedResources.id))
    .where(and(eq(preparedResources.assignedSessionId,sessionId),eq(pudgeAllocations.state,'paid')));
  return record?{sessionId,record,completed:Boolean(loaded.trial.session.completedAt)}:null;
}

export async function GET(_:Request,{params}:Context){
  const access=await context(params);
  if(!access)return unavailable();
  const {sessionId,record}=access;
  const rows=await db.select().from(quotaCellApprovals).where(eq(quotaCellApprovals.sessionId,sessionId));
  const payment=rows.find(row=>row.kind==='payment');
  const [signing]=payment?await db.select({signed:temporaryWalletRequests.signedTransaction}).from(temporaryWalletRequests)
    .where(eq(temporaryWalletRequests.sessionId,sessionId)):[];
  let receipt=null;
  if(payment?.hash&&payment.unsignedTransaction){
    const owner=await Address.fromString(record.allocation.address,client);
    const campaign=inspectCrowdCellCreation(Transaction.fromBytes(payment.unsignedTransaction),owner.script);
    const signatureMatches=signing?.signed&&Transaction.from(JSON.parse(signing.signed)).hash()===payment.hash;
    if(signatureMatches&&payment.state==='approved'){
      const chain=payment.confirmedAt?{status:'verified',confirmations:6}:
        await inspectPudgeTransaction(payment.hash).catch(()=>({status:'unavailable',confirmations:0}));
      if(!payment.confirmedAt&&chain.status==='committed'&&chain.confirmations>=6){
        await db.update(quotaCellApprovals).set({confirmedAt:new Date()}).where(and(eq(quotaCellApprovals.sessionId,sessionId),
          eq(quotaCellApprovals.kind,'payment'),eq(quotaCellApprovals.hash,payment.hash)));
      }
      receipt={status:chain.confirmations>=6?'verified':chain.status,confirmations:chain.confirmations,hash:payment.hash,
        campaignUrl:chain.confirmations>=6?`https://crowdcell.vercel.app/campaigns/${crowdCellCampaignId(txHash.parse(payment.hash) as `0x${string}`)}`:null};
    }
    return response({approvals:rows.map(({kind,state,hash})=>({kind,state,hash})),
      campaign:{title:campaign.title,capacity:campaign.capacity.toString()},receipt,accounting:record.accounting&&
        {...record.accounting,sweepTx:record.allocation.returnTx}});
  }
  return response({approvals:rows.map(({kind,state,hash})=>({kind,state,hash})),campaign:null,receipt});
}

export async function POST(request:Request,{params}:Context){
  if(request.headers.get('sec-fetch-site')!=='same-origin'||request.headers.get('content-type')!=='application/json')return unavailable();
  const access=await context(params);
  if(!access)return unavailable();
  const body=await request.text();
  if(body.length>25000)return response({error:'Wallet request is too large.'},413);
  try{
    const input=operation.parse(JSON.parse(body));
    const {sessionId,record:{resource,allocation}}=access;
    if(input.action==='export-creator'){
      const [wallet]=await db.select().from(recoverableTrialWallets).where(and(
        eq(recoverableTrialWallets.resourceId,resource.id),eq(recoverableTrialWallets.transactionPolicy,'crowdcell-create')));
      if(!wallet?.campaignAccounting||!wallet.recoveredAt||!(access.completed||resource.expiresAt&&resource.expiresAt<=new Date()))
        return unavailable();
      const key=openManagedWallet(resource.id,wallet.sealedKey);
      return new Response(key+'\n',{headers:{'Cache-Control':'no-store','Content-Type':'application/octet-stream',
        'Content-Disposition':'attachment; filename="pudge-campaign-creator.key"','X-Content-Type-Options':'nosniff'}});
    }
    if(access.completed)return unavailable();
    if(input.action==='resume-payment'){
      const [approved]=await db.select().from(quotaCellApprovals).where(and(eq(quotaCellApprovals.sessionId,sessionId),
        eq(quotaCellApprovals.kind,'payment'),eq(quotaCellApprovals.state,'approved'),eq(quotaCellApprovals.hash,input.hash)));
      if(!approved?.unsignedTransaction||resource.retired||!resource.expiresAt||resource.expiresAt<=new Date())return unavailable();
      const existing=await inspectPudgeTransaction(input.hash);
      if(['committed','pending','proposed'].includes(existing.status))return response({hash:input.hash,state:existing.status});
      const unsigned=Transaction.fromBytes(approved.unsignedTransaction);
      const signedResult=await signTemporaryWallet(new Request(request.url,{method:'POST',body:JSON.stringify({
        packId:resource.packId,sessionId,resourceId:resource.id,sessionToken:'',operation:'sign',transaction:unsigned,
      },(_,value)=>typeof value==='bigint'?`0x${value.toString(16)}`:value)}));
      if(!signedResult.ok)return signedResult;
      const signed=Transaction.from((await signedResult.json()).transaction);
      if(signed.hash()!==input.hash)throw new Error('The signed campaign did not match the approved hash.');
      if(await client.sendTransaction(signed)!==signed.hash())throw new Error('Pudge returned a different campaign hash.');
      return response({hash:input.hash,state:'submitted'});
    }
    return await db.transaction(async tx=>{
      const [current]=await tx.select().from(preparedResources).where(eq(preparedResources.id,resource.id)).for('update');
      if(current?.retired||!current?.expiresAt||current.expiresAt<=new Date())return unavailable();
      const approvals=await tx.select().from(quotaCellApprovals).where(eq(quotaCellApprovals.sessionId,sessionId));
      if(input.action==='connect'){
        const previous=approvals.find(row=>row.kind==='connect');
        if(previous&&previous.state!=='rejected')return response({state:previous.state});
        await tx.insert(quotaCellApprovals).values({sessionId,kind:'connect'})
          .onConflictDoUpdate({target:[quotaCellApprovals.sessionId,quotaCellApprovals.kind],set:{state:'pending'}});
        return response({state:'pending'});
      }
      if(input.action==='payment'){
        if(!approvals.some(row=>row.kind==='connect'&&row.state==='approved'))return unavailable();
        const transaction=Transaction.fromBytes(input.transaction);
        const owner=await Address.fromString(allocation.address,client);
        inspectCrowdCellCreation(transaction,owner.script);
        const previous=approvals.find(row=>row.kind==='payment');
        const canonical=transaction.toHex();
        if(previous?.unsignedTransaction===canonical&&previous.state!=='rejected')
          return response({state:previous.state,hash:previous.hash});
        if(previous&&previous.state!=='rejected')return response({error:'A different campaign request already exists.'},409);
        const hash=transaction.hash();
        await tx.insert(quotaCellApprovals).values({sessionId,kind:'payment',hash,unsignedTransaction:canonical})
          .onConflictDoUpdate({target:[quotaCellApprovals.sessionId,quotaCellApprovals.kind],
            set:{state:'pending',hash,unsignedTransaction:canonical}});
        return response({state:'pending',hash});
      }
      const previous=approvals.find(row=>row.kind===input.kind);
      if(!previous||previous.state!=='pending'||previous.hash!==input.hash)return response({error:'This request changed. Reload to review it.'},409);
      await tx.update(quotaCellApprovals).set({state:input.approve?'approved':'rejected'})
        .where(and(eq(quotaCellApprovals.sessionId,sessionId),eq(quotaCellApprovals.kind,input.kind)));
      return response({state:input.approve?'approved':'rejected'});
    });
  }catch(error){
    return response({error:error instanceof Error&&!(error instanceof z.ZodError)?error.message:'Invalid wallet request.'},400);
  }
}
