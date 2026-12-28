import {Transaction} from '@ckb-ccc/core';
import {and,asc,eq,gt,isNull,lt,or} from 'drizzle-orm';
import {db} from '../db';
import {preparedResources,pudgeAllocations,pudgePools,quotaCellApprovals,temporaryWalletRequests} from '../schema';
import {submitApprovedCampaign} from './campaign-signing';
import {advancePayout,type PayoutStep} from './payout-journal';
import {pudgePayoutChain} from './payout-chain';
import {recoverableWalletPools} from './recoverable-wallet-profile';
import {recordRecoveryHealth,recoverTrialWallets} from './wallet-recovery';

/** Hosted pool signers, as `pool UUID|private key` pairs. A pool without one is paid out from elsewhere. */
function hostedSigner(poolId:string) {
  return (process.env.TRYCOVE_HOSTED_POOL_SIGNERS||'').split(',').map(entry=>entry.trim().split('|')).find(([id])=>id===poolId)?.[1];
}

/** Move one session's payout forward, or the pool's oldest. Budget, expiry and balance limits are enforced inside the journal. */
export async function advanceHostedPayout(poolId:string,sessionId?:string):Promise<PayoutStep|{state:'elsewhere'}> {
  const key=hostedSigner(poolId);
  if(!key)return {state:'elsewhere'};
  const [pool]=await db.select({expiresAt:pudgePools.hostedExpiresAt}).from(pudgePools).where(eq(pudgePools.id,poolId));
  if(!pool?.expiresAt)return {state:'expired'};
  const chain=await pudgePayoutChain(key);
  const config={poolId,expiresAt:pool.expiresAt,sessionId};
  const step=await advancePayout(config,chain);
  return step.state==='prepared'?advancePayout(config,chain):step;
}

const payoutProblems=['failed','review','expired'];

/** Every waiting payout gets a turn. The first problem found is the one reported. */
async function advancePayouts(poolId:string,deadline:number) {
  const waiting=await db.select({sessionId:pudgeAllocations.sessionId}).from(pudgeAllocations)
    .where(and(eq(pudgeAllocations.poolId,poolId),eq(pudgeAllocations.state,'reserved'))).orderBy(asc(pudgeAllocations.reservedAt)).limit(10);
  const states:string[]=[];
  for(const sessionId of waiting.length?waiting.map(row=>row.sessionId):[undefined]){
    if(states.length&&Date.now()>=deadline)break;
    states.push(await advanceHostedPayout(poolId,sessionId).then(step=>step.state,()=>'failed'));
  }
  return states.find(state=>payoutProblems.includes(state))??states[0];
}

/** Send campaigns that were approved but never reached Pudge, for example after the tester closed the tab. */
async function resumeCampaigns(poolId:string) {
  const rows=await db.select({sessionId:quotaCellApprovals.sessionId,unsigned:quotaCellApprovals.unsignedTransaction,resourceId:preparedResources.id})
    .from(quotaCellApprovals)
    .leftJoin(temporaryWalletRequests,eq(temporaryWalletRequests.sessionId,quotaCellApprovals.sessionId))
    .innerJoin(preparedResources,eq(preparedResources.assignedSessionId,quotaCellApprovals.sessionId))
    .innerJoin(pudgeAllocations,eq(pudgeAllocations.sessionId,quotaCellApprovals.sessionId))
    .where(and(eq(pudgeAllocations.poolId,poolId),eq(quotaCellApprovals.kind,'payment'),eq(quotaCellApprovals.state,'approved'),
      isNull(quotaCellApprovals.confirmedAt),gt(preparedResources.expiresAt,new Date()),eq(preparedResources.retired,false),
      or(isNull(temporaryWalletRequests.id),lt(temporaryWalletRequests.createdAt,new Date(Date.now()-120_000))))).limit(3);
  const states:string[]=[];
  for(const row of rows)if(row.unsigned)states.push((await submitApprovedCampaign({sessionId:row.sessionId,resourceId:row.resourceId,
    transaction:Transaction.fromBytes(row.unsigned)})).state);
  return states;
}

export type MaintenanceReport={packId:string;payout:string;campaigns:string[];recovery:string[];admissionsOpen:boolean|null};

/** One pass over one pool. A failing step is reported and never stops the others. */
export async function maintainPool(packId:string,budgetMs=20_000):Promise<MaintenanceReport|null> {
  const pool=recoverableWalletPools().find(item=>item.packId===packId);
  if(!pool)return null;
  const deadline=Date.now()+budgetMs;
  const payout=await advancePayouts(pool.poolId,deadline);
  const campaigns=pool.policy==='crowdcell-create'?await resumeCampaigns(pool.poolId).catch(()=>['failed']):[];
  const recovery=await recoverTrialWallets(pool.poolId,deadline).catch(()=>({results:['failed'],healthy:false}));
  let admissionsOpen:boolean|null=null;
  // Only a runner that can also fund wallets may vouch for new admissions.
  if(pool.policy==='crowdcell-create'&&payout!=='elsewhere')
    admissionsOpen=await recordRecoveryHealth(pool.poolId,recovery.healthy&&!payoutProblems.includes(payout)).catch(()=>false);
  return {packId,payout,campaigns,recovery:recovery.results,admissionsOpen};
}
