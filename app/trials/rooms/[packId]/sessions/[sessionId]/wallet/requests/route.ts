import {Address,ClientPublicTestnet,Transaction} from '@ckb-ccc/core';
import {and,eq} from 'drizzle-orm';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {db} from '@/lib/db';
import {preparedResources,pudgeAllocations,quotaCellApprovals,recoverableTrialWallets} from '@/lib/schema';
import {checkCrowdCellDeadline,inspectCrowdCellCreation} from '@/lib/trials/crowdcell-campaign-policy';
import {fundedRoom} from '@/lib/trials/funded-admission';
import {readPrivateTrial} from '@/lib/trials/private-trial-access';
import {PUDGE_RPC_URL,pudgeTip,txHash} from '@/lib/trials/pudge-chain';
import {recoverableWalletProfile} from '@/lib/trials/recoverable-wallet-profile';
import {openManagedWallet} from '@/lib/trials/managed-pocket-wallet';
import {campaignErrorStatus,submitApprovedCampaign} from '@/lib/trials/campaign-signing';
import {advanceHostedPayout} from '@/lib/trials/pool-maintenance';
import {endWalletSession} from '@/lib/trials/end-wallet-session';
import {keepPlace} from '@/lib/trials/wallet-lease';
import {readWalletSession} from '@/lib/trials/wallet-session-store';
import {advanceRecovery} from '@/lib/trials/wallet-recovery';

type Context={params:Promise<{packId:string;sessionId:string}>};
const paymentHex=z.string().max(24000).regex(/^0x(?:[a-f0-9]{2})+$/);
const operation=z.discriminatedUnion('action',[
  z.object({action:z.literal('connect')}),
  z.object({action:z.literal('payment'),transaction:paymentHex}),
  z.object({action:z.literal('decide'),kind:z.enum(['connect','payment']),hash:txHash.nullable(),approve:z.boolean()}),
  z.object({action:z.literal('export-creator')}),
  z.object({action:z.literal('advance')}),
  z.object({action:z.literal('end')}),
  z.object({action:z.literal('resume-payment'),hash:txHash}),
]);
const response=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});
const unavailable=()=>response({error:'Trial wallet unavailable.'},403);
const client=new ClientPublicTestnet({url:PUDGE_RPC_URL,fallbacks:[]});

async function context(params:Context['params']){
  const {packId,sessionId}=await params;
  const loaded=await readPrivateTrial(packId,sessionId);
  if(!loaded||!fundedRoom(packId)||recoverableWalletProfile(loaded.trial.definition)?.policy!=='crowdcell-create')return null;
  const [record]=await db.select({resource:preparedResources,allocation:pudgeAllocations}).from(preparedResources)
    .innerJoin(pudgeAllocations,eq(pudgeAllocations.sessionId,preparedResources.assignedSessionId))
    .innerJoin(recoverableTrialWallets,eq(recoverableTrialWallets.resourceId,preparedResources.id))
    .where(eq(preparedResources.assignedSessionId,sessionId));
  return record?{sessionId,record,trial:loaded.trial.session,completed:Boolean(loaded.trial.session.completedAt)}:null;
}

export async function GET(_:Request,{params}:Context){
  const access=await context(params);
  if(access&&!access.completed){
    const [asked]=await db.select({kind:quotaCellApprovals.kind}).from(quotaCellApprovals).where(eq(quotaCellApprovals.sessionId,access.sessionId)).limit(1);
    await keepPlace(access.record.resource,access.trial,Boolean(asked));
  }
  const session=access&&await readWalletSession(access.sessionId,access.completed);
  return session?response(session):unavailable();
}

/** Open sessions move their own wallet along: first its funding, then the return of leftover change. */
async function advance(sessionId:string,resourceId:string,poolId:string,funding:string){
  if(funding==='reserved')return (await advanceHostedPayout(poolId,sessionId)).state;
  return funding==='paid'?advanceRecovery(resourceId):'idle';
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
    if(input.action==='advance')return response({state:await advance(sessionId,resource.id,allocation.poolId,allocation.state)
      .catch(()=>'retry')});
    if(input.action==='end'){
      const state=await endWalletSession(sessionId);
      return state==='approved'?response({error:'You already approved a payment, so this trial has to finish.'},409):
        state==='ended'?response({state}):unavailable();
    }
    if(allocation.state!=='paid')return unavailable();
    if(input.action==='export-creator'){
      const [wallet]=await db.select().from(recoverableTrialWallets).where(and(
        eq(recoverableTrialWallets.resourceId,resource.id),eq(recoverableTrialWallets.transactionPolicy,'crowdcell-create')));
      // Reconciling the campaign ends Trycove's use of this key, so its creator can take it from then on.
      if(!wallet?.campaignAccounting||!wallet.recoveredAt||!wallet.retiredAt)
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
      return response(await submitApprovedCampaign({sessionId,resourceId:resource.id,
        transaction:Transaction.fromBytes(approved.unsignedTransaction)}));
    }
    // Read before any row is locked. A slow node is no reason to refuse: signing checks the deadline again.
    const tip=input.action==='payment'?await pudgeTip().catch(()=>null):null;
    return await db.transaction(async tx=>{
      const [current]=await tx.select().from(preparedResources).where(eq(preparedResources.id,resource.id)).for('update');
      if(current?.retired||!current?.expiresAt||current.expiresAt<=new Date())return unavailable();
      const approvals=await tx.select().from(quotaCellApprovals).where(eq(quotaCellApprovals.sessionId,sessionId));
      if(input.action==='connect'){
        const previous=approvals.find(row=>row.kind==='connect');
        if(previous&&previous.state!=='rejected')return response({state:previous.state});
        await keepPlace(current,access.trial,true,tx);
        await tx.insert(quotaCellApprovals).values({sessionId,kind:'connect'})
          .onConflictDoUpdate({target:[quotaCellApprovals.sessionId,quotaCellApprovals.kind],set:{state:'pending'}});
        return response({state:'pending'});
      }
      if(input.action==='payment'){
        if(!approvals.some(row=>row.kind==='connect'&&row.state==='approved'))return unavailable();
        const transaction=Transaction.fromBytes(input.transaction);
        const owner=await Address.fromString(allocation.address,client);
        const {title,capacity,deadline}=inspectCrowdCellCreation(transaction,owner.script);
        const campaign={title,capacity:capacity.toString()};
        const previous=approvals.find(row=>row.kind==='payment');
        const canonical=transaction.toHex();
        if(previous?.unsignedTransaction===canonical&&previous.state!=='rejected')
          return response({state:previous.state,hash:previous.hash,campaign});
        if(previous&&previous.state!=='rejected')return response({error:'A different campaign request already exists.'},409);
        if(tip!==null)checkCrowdCellDeadline(deadline,tip);
        const hash=transaction.hash();
        await tx.insert(quotaCellApprovals).values({sessionId,kind:'payment',hash,unsignedTransaction:canonical})
          .onConflictDoUpdate({target:[quotaCellApprovals.sessionId,quotaCellApprovals.kind],
            set:{state:'pending',hash,unsignedTransaction:canonical}});
        return response({state:'pending',hash,campaign});
      }
      const previous=approvals.find(row=>row.kind===input.kind);
      if(!previous||previous.state!=='pending'||previous.hash!==input.hash)return response({error:'This request changed. Reload to review it.'},409);
      await tx.update(quotaCellApprovals).set({state:input.approve?'approved':'rejected'})
        .where(and(eq(quotaCellApprovals.sessionId,sessionId),eq(quotaCellApprovals.kind,input.kind)));
      return response({state:input.approve?'approved':'rejected'});
    });
  }catch(error){
    return response({error:error instanceof Error&&!(error instanceof z.ZodError)?error.message:'Invalid wallet request.'},campaignErrorStatus(error));
  }
}
