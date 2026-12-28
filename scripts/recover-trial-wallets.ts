import {Address,ClientPublicTestnet,SignerCkbPrivateKey,Transaction} from '@ckb-ccc/core';
import {and,eq,isNotNull,isNull,lte,or,sql} from 'drizzle-orm';
import {db} from '../lib/db';
import {guidedTrialSessions,preparedResources,pudgeAllocations,pudgePools,recoverableTrialWallets,temporaryWalletRequests,trialWalletRecoveryHealth} from '../lib/schema';
import {openManagedWallet} from '../lib/trials/managed-pocket-wallet';
import {checkPudge,inspectPudgeTransaction,PUDGE_RPC_URL,pudgeBalance,readVerifiedPudgeTransfer,SHANNONS} from '../lib/trials/pudge-chain';
import {inspectCrowdCellCreation} from '../lib/trials/crowdcell-campaign-policy';

const client=new ClientPublicTestnet({url:PUDGE_RPC_URL,fallbacks:[]});
const maxFee=1_000_000n;
const fee=100_000n;
const creatorReserve=62n*SHANNONS;
const recoveryDue=(now:Date)=>and(isNull(recoverableTrialWallets.recoveredAt),eq(pudgeAllocations.state,'paid'),
  or(isNotNull(guidedTrialSessions.completedAt),lte(preparedResources.expiresAt,now)));

async function advanceRecovery(resourceId:string){
  return db.transaction(async tx=>{
    const [resource]=await tx.select().from(preparedResources).where(eq(preparedResources.id,resourceId)).for('update');
    if(!resource)return 'skipped';
    const [record]=await tx.select({wallet:{
      resourceId:recoverableTrialWallets.resourceId,sessionId:recoverableTrialWallets.sessionId,
      retiredAt:recoverableTrialWallets.retiredAt,sealedKey:recoverableTrialWallets.sealedKey,signedSweep:recoverableTrialWallets.signedSweep,
      transactionPolicy:sql<string>`coalesce(to_jsonb(${recoverableTrialWallets})->>'transaction_policy','transfer')`,
    },allocation:pudgeAllocations,pool:pudgePools})
      .from(recoverableTrialWallets)
      .innerJoin(guidedTrialSessions,eq(guidedTrialSessions.id,recoverableTrialWallets.sessionId))
      .innerJoin(pudgeAllocations,eq(pudgeAllocations.sessionId,recoverableTrialWallets.sessionId))
      .innerJoin(pudgePools,eq(pudgePools.id,pudgeAllocations.poolId))
      .innerJoin(preparedResources,eq(preparedResources.id,recoverableTrialWallets.resourceId))
      .where(and(eq(recoverableTrialWallets.resourceId,resourceId),recoveryDue(new Date())));
    if(!record)return 'skipped';
    const {wallet,allocation,pool}=record;
    if(wallet.transactionPolicy==='crowdcell-create'){
      const [signature]=await tx.select({value:temporaryWalletRequests.signedTransaction}).from(temporaryWalletRequests)
        .where(eq(temporaryWalletRequests.sessionId,wallet.sessionId));
      if(signature?.value)return recoverCampaignChange(tx,record,Transaction.from(JSON.parse(signature.value)));
    }
    if(!wallet.retiredAt){
      await tx.update(preparedResources).set({enabled:false,retired:true,expiresAt:new Date()}).where(eq(preparedResources.id,resourceId));
      await tx.update(recoverableTrialWallets).set({retiredAt:new Date()}).where(eq(recoverableTrialWallets.resourceId,resourceId));
      return 'retired';
    }

    await checkPudge();
    const signer=new SignerCkbPrivateKey(client,openManagedWallet(resourceId,wallet.sealedKey));
    const source=await signer.getRecommendedAddressObj();
    const destination=await Address.fromString(pool.address,client);
    if(source.toString()!==allocation.address||source.script.eq(destination.script))throw Error('Recovery identity mismatch');
    if(wallet.signedSweep){
      const sweep=Transaction.fromBytes(wallet.signedSweep);
      if(sweep.outputs.length!==1||sweep.outputs[0].type||sweep.outputsData[0]!=='0x'||
        !sweep.outputs[0].lock.eq(destination.script))throw Error('Recovery destination mismatch');
      const inputs=await Promise.all(sweep.inputs.map(input=>client.getCell(input.previousOutput)));
      if(!inputs.length||inputs.length>12||inputs.some(cell=>!cell||cell.cellOutput.type||cell.outputData!=='0x'||
        !cell.cellOutput.lock.eq(source.script)))throw Error('Recovery input mismatch');
      const paidFee=inputs.reduce((total,cell)=>total+cell!.cellOutput.capacity,0n)-sweep.outputs[0].capacity;
      if(paidFee<=0n||paidFee>maxFee)throw Error('Recovery fee outside policy');
      const hash=sweep.hash();
      const receipt=await inspectPudgeTransaction(hash);
      if(receipt.status==='committed'&&receipt.confirmations>=6){
        const verified=await readVerifiedPudgeTransfer({hash,index:0,from:source.toString(),to:destination.toString(),
          after:wallet.retiredAt,maxFee});
        if(await pudgeBalance(source.toString())!==0n)return 'review';
        await tx.update(pudgeAllocations).set({returnTx:hash,returnedShannons:verified.capacity.toString()})
          .where(and(eq(pudgeAllocations.sessionId,wallet.sessionId),isNull(pudgeAllocations.returnTx)));
        await tx.update(recoverableTrialWallets).set({recoveredAt:new Date(),signedSweep:null}).where(eq(recoverableTrialWallets.resourceId,resourceId));
        return 'recovered';
      }
      if(receipt.status==='unknown'){
        const live=await Promise.all(sweep.inputs.map(input=>client.getCellLive(input.previousOutput)));
        if(live.some(cell=>!cell))return 'review';
        if(await client.sendTransaction(sweep)!==hash)throw Error('Recovery returned a conflicting transaction hash');
        return 'submitted';
      }
      return receipt.status==='rejected'?'review':'waiting';
    }

    const [signature]=await tx.select({value:temporaryWalletRequests.signedTransaction}).from(temporaryWalletRequests)
      .where(eq(temporaryWalletRequests.sessionId,wallet.sessionId));
    if(signature?.value){
      const payment=Transaction.from(JSON.parse(signature.value));
      const receipt=await inspectPudgeTransaction(payment.hash());
      if(receipt.status==='pending'||receipt.status==='proposed'||receipt.status==='committed'&&receipt.confirmations<6)return 'waiting';
    }
    const {cells}=await client.findCellsPaged({script:source.script,scriptType:'lock',scriptSearchMode:'exact'},'asc',13);
    if(cells.length>12||cells.some(cell=>!cell.cellOutput.lock.eq(source.script)||cell.cellOutput.type||cell.outputData!=='0x'))return 'review';
    const live=await Promise.all(cells.map(cell=>client.getCellLive(cell.outPoint,true)));
    if(live.some((cell,index)=>!cell||cell.cellOutput.capacity!==cells[index].cellOutput.capacity||
      cell.cellOutput.type||cell.outputData!=='0x'||!cell.cellOutput.lock.eq(source.script)))return 'waiting';
    const amount=cells.reduce((total,cell)=>total+cell.cellOutput.capacity,0n)-fee;
    if(amount<61n*SHANNONS)return 'review';
    const unsigned=Transaction.from({inputs:cells.map(cell=>({previousOutput:cell.outPoint})),
      outputs:[{lock:destination.script,capacity:amount}],outputsData:['0x']});
    const signed=await signer.signOnlyTransaction(await signer.prepareTransaction(unsigned));
    await client.estimateCycles(signed);
    await tx.update(recoverableTrialWallets).set({signedSweep:signed.toHex()}).where(eq(recoverableTrialWallets.resourceId,resourceId));
    return 'prepared';
  });
}

type RecoveryTransaction=Parameters<Parameters<typeof db.transaction>[0]>[0];
type RecoveryRecord={wallet:Pick<typeof recoverableTrialWallets.$inferSelect,'resourceId'|'sessionId'|'sealedKey'|'signedSweep'|'retiredAt'>;allocation:typeof pudgeAllocations.$inferSelect;
  pool:typeof pudgePools.$inferSelect};

async function recoverCampaignChange(tx:RecoveryTransaction,{wallet,allocation,pool}:RecoveryRecord,payment:Transaction){
  const hash=payment.hash();
  const receipt=await inspectPudgeTransaction(hash);
  // An already issued signature may still be broadcast after the trial closes.
  if(receipt.status!=='committed'||receipt.confirmations<6)return 'waiting for campaign';
  const signer=new SignerCkbPrivateKey(client,openManagedWallet(wallet.resourceId,wallet.sealedKey));
  const source=await signer.getRecommendedAddressObj();
  const destination=await Address.fromString(pool.address,client);
  if(source.toString()!==allocation.address||source.script.eq(destination.script))throw Error('Recovery identity mismatch');
  const campaign=inspectCrowdCellCreation(payment,source.script);
  const inputs=await Promise.all(payment.inputs.map(input=>client.getCell(input.previousOutput)));
  if(inputs.some(cell=>!cell||cell.cellOutput.type||cell.outputData!=='0x'||!cell.cellOutput.lock.eq(source.script)))
    throw Error('Campaign funding inputs could not be verified');
  const creationFee=inputs.reduce((total,cell)=>total+cell!.cellOutput.capacity,0n)-
    payment.outputs.reduce((total,output)=>total+output.capacity,0n);
  if(creationFee<=0n||creationFee>maxFee)throw Error('Campaign fee outside policy');
  if(!wallet.retiredAt){
    // End the managed signing lease only after the campaign is confirmed.
    // The owner key stays available for a private handover after reconciliation.
    await tx.update(preparedResources).set({enabled:false,retired:true}).where(eq(preparedResources.id,wallet.resourceId));
    await tx.update(recoverableTrialWallets).set({retiredAt:new Date()}).where(eq(recoverableTrialWallets.resourceId,wallet.resourceId));
  }
  const change=payment.outputs[1]?.capacity??0n;
  const returnAmount=change-creatorReserve-fee;
  const complete=async (retained:bigint,recovered:bigint,recoveryFee:bigint)=>{
    await tx.update(recoverableTrialWallets).set({recoveredAt:new Date(),signedSweep:null,campaignAccounting:{
      campaignTx:hash,committedShannons:campaign.capacity.toString(),creationFeeShannons:creationFee.toString(),
      retainedShannons:retained.toString(),recoveredShannons:recovered.toString(),recoveryFeeShannons:recoveryFee.toString(),
    }}).where(eq(recoverableTrialWallets.resourceId,wallet.resourceId));
    return 'campaign reconciled';
  };
  if(returnAmount<61n*SHANNONS&&!wallet.signedSweep)return complete(change,0n,0n);
  const previousOutput={txHash:hash,index:1n};
  if(wallet.signedSweep){
    const sweep=Transaction.fromBytes(wallet.signedSweep);
    if(sweep.inputs.length!==1||!sweep.inputs[0].previousOutput.eq(previousOutput)||sweep.outputs.length!==2||
      !sweep.outputs[0].lock.eq(destination.script)||sweep.outputs[0].capacity!==returnAmount||
      !sweep.outputs[1].lock.eq(source.script)||sweep.outputs[1].capacity!==creatorReserve||
      sweep.outputs.some((output,index)=>output.type||sweep.outputsData[index]!=='0x'))throw Error('Campaign change sweep mismatch');
    const sweepHash=sweep.hash();
    const status=await inspectPudgeTransaction(sweepHash);
    if(status.status==='committed'&&status.confirmations>=6){
      await tx.update(pudgeAllocations).set({returnTx:sweepHash,returnedShannons:returnAmount.toString()})
        .where(and(eq(pudgeAllocations.sessionId,wallet.sessionId),isNull(pudgeAllocations.returnTx)));
      return complete(creatorReserve,returnAmount,fee);
    }
    if(status.status==='unknown'&&await client.getCellLive(previousOutput,true)){
      if(await client.sendTransaction(sweep)!==sweepHash)throw Error('Campaign sweep returned a conflicting transaction hash');
      return 'submitted campaign change';
    }
    return 'waiting for campaign change';
  }
  const live=await client.getCellLive(previousOutput,true);
  if(!live||live.cellOutput.capacity!==change||!live.cellOutput.lock.eq(source.script)||live.cellOutput.type||live.outputData!=='0x')
    return 'campaign change requires review';
  const unsigned=Transaction.from({inputs:[{previousOutput}],outputs:[
    {lock:destination.script,capacity:returnAmount},{lock:source.script,capacity:creatorReserve},
  ],outputsData:['0x','0x']});
  const signed=await signer.signTransaction(unsigned);
  await client.estimateCycles(signed);
  await tx.update(recoverableTrialWallets).set({signedSweep:signed.toHex()}).where(eq(recoverableTrialWallets.resourceId,wallet.resourceId));
  return 'prepared campaign change';
}

async function main(){
  if((!process.env.DATABASE_URL && process.env.TRYCOVE_RECOVERY_LOCAL_FIXTURE!=='1')||
    !/^[a-f0-9]{64}$/i.test(process.env.TRYCOVE_MANAGED_WALLET_KEY||''))
    throw Error('An authorized recovery database and wallet vault are required');
  const poolScope=process.env.TRYCOVE_RECOVERY_POOL_ID;
  if(poolScope&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(poolScope))
    throw Error('Invalid scoped recovery pool');
  const candidates=await db.select({id:recoverableTrialWallets.resourceId}).from(recoverableTrialWallets)
    .innerJoin(guidedTrialSessions,eq(guidedTrialSessions.id,recoverableTrialWallets.sessionId))
    .innerJoin(preparedResources,eq(preparedResources.id,recoverableTrialWallets.resourceId))
    .innerJoin(pudgeAllocations,eq(pudgeAllocations.sessionId,recoverableTrialWallets.sessionId))
    .where(and(recoveryDue(new Date()),poolScope?eq(pudgeAllocations.poolId,poolScope):undefined)).limit(5);
  let healthy=true;
  for(const row of candidates) {
    try{
      const result=await advanceRecovery(row.id);
      if(result.includes('review'))healthy=false;
      console.log('Pudge wallet recovery',result);
    }catch{console.error('Pudge wallet recovery step failed. The journal is retained.');process.exitCode=1;healthy=false;}
  }
  if(poolScope){
    if(healthy)await checkPudge().catch(()=>{healthy=false;});
    if(!healthy){
      await db.delete(trialWalletRecoveryHealth).where(eq(trialWalletRecoveryHealth.poolId,poolScope));
      process.exitCode=1;
      return;
    }
    const checkedAt=new Date();
    await db.insert(trialWalletRecoveryHealth).values({poolId:poolScope,checkedAt})
      .onConflictDoUpdate({target:trialWalletRecoveryHealth.poolId,set:{checkedAt}});
  }
}

void main().then(()=>process.exit(process.exitCode??0)).catch(()=>{
  console.error('Pudge wallet recovery stopped.');process.exit(1);
});
