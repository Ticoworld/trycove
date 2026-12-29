import {Address,ClientPublicTestnet,Transaction} from '@ckb-ccc/core';
import {and,eq} from 'drizzle-orm';
import {db} from '../db';
import {guidedTrialSessions,preparedResources,pudgeAllocations,quotaCellApprovals,recoverableTrialWallets,temporaryWalletRequests} from '../schema';
import {crowdCellCampaignId,inspectCrowdCellCreation} from './crowdcell-campaign-policy';
import {inspectPudgeTransaction,PUDGE_RPC_URL,txHash} from './pudge-chain';
import {leaseEnd} from './wallet-lease';
import type {WalletSession} from './wallet-session';

const client=new ClientPublicTestnet({url:PUDGE_RPC_URL,fallbacks:[]});

/** A slow node must not hold up an approval, so the chain gets a few seconds and the page asks again. */
async function inspect(hash:string) {
  const slow=new Promise<null>(resolve=>setTimeout(resolve,9000,null));
  return await Promise.race([inspectPudgeTransaction(hash),slow]).catch(()=>null)??{status:'unavailable',confirmations:0};
}

/** The caller must already have authorized this private session. `checkChain` is off for first paint. */
export async function readWalletSession(sessionId:string,completed:boolean,checkChain=true):Promise<WalletSession|null> {
  const [[record],rows,[signing]]=await Promise.all([
    db.select({resource:preparedResources,allocation:pudgeAllocations,
      trial:{startedAt:guidedTrialSessions.startedAt,definitionSnapshot:guidedTrialSessions.definitionSnapshot},accounting:recoverableTrialWallets.campaignAccounting,
      recoveredAt:recoverableTrialWallets.recoveredAt}).from(preparedResources)
      .innerJoin(pudgeAllocations,eq(pudgeAllocations.sessionId,preparedResources.assignedSessionId))
      .innerJoin(recoverableTrialWallets,eq(recoverableTrialWallets.resourceId,preparedResources.id))
      .innerJoin(guidedTrialSessions,eq(guidedTrialSessions.id,preparedResources.assignedSessionId))
      .where(eq(preparedResources.assignedSessionId,sessionId)),
    db.select().from(quotaCellApprovals).where(eq(quotaCellApprovals.sessionId,sessionId)),
    db.select({transaction:temporaryWalletRequests.signedTransaction}).from(temporaryWalletRequests)
      .where(eq(temporaryWalletRequests.sessionId,sessionId)),
  ]);
  if(!record)return null;
  const {resource,allocation,trial,accounting,recoveredAt}=record;
  const payment=rows.find(row=>row.kind==='payment');
  const session:WalletSession={
    funding:allocation.state,resourceId:resource.id,expiresAt:resource.expiresAt&&leaseEnd(trial).toISOString(),
    open:!completed&&!resource.retired&&allocation.state!=='cancelled'&&Boolean(resource.expiresAt&&resource.expiresAt>new Date()),
    approvals:rows.map(({kind,state,hash})=>({kind,state,hash})),recovered:Boolean(recoveredAt),
    campaign:null,signed:false,receipt:null,accounting:null,
  };
  if(!payment?.hash||!payment.unsignedTransaction)return session;
  const owner=await Address.fromString(allocation.address,client);
  const campaign=inspectCrowdCellCreation(Transaction.fromBytes(payment.unsignedTransaction),owner.script);
  session.campaign={title:campaign.title,capacity:campaign.capacity.toString()};
  session.signed=payment.state==='approved'&&Boolean(signing?.transaction)&&
    Transaction.from(JSON.parse(signing.transaction!)).hash()===payment.hash;
  session.accounting=accounting&&{...accounting,sweepTx:allocation.returnTx};
  if(!session.signed)return session;
  const chain=payment.confirmedAt?{status:'committed',confirmations:6}:checkChain?await inspect(payment.hash):{status:'checking',confirmations:0};
  const verified=chain.status==='committed'&&chain.confirmations>=6;
  if(verified&&!payment.confirmedAt)await db.update(quotaCellApprovals).set({confirmedAt:new Date()})
    .where(and(eq(quotaCellApprovals.sessionId,sessionId),eq(quotaCellApprovals.kind,'payment'),eq(quotaCellApprovals.hash,payment.hash)));
  session.receipt={status:verified?'verified':chain.status,confirmations:Math.min(6,chain.confirmations),hash:payment.hash,
    campaignUrl:verified?`https://crowdcell.vercel.app/campaigns/${crowdCellCampaignId(txHash.parse(payment.hash) as `0x${string}`)}`:null};
  return session;
}
