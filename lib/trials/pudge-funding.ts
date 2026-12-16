import {randomUUID} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {lockProjectPermission} from '../authorization';
import {db} from '../db';
import {guidedTrialSessions, pudgeAllocations, pudgePools, trialPacks} from '../schema';
import {tokenMatches} from './guided-room-store';
import {pudgeAddress, pudgeBalance, SHANNONS, verifyPudgeTransfer} from './pudge-chain';
import {readPackVersion} from './trial-packs';

export function pudgeFundingEnabled() {
  return process.env.TRYCOVE_PUDGE_FUNDING === '1';
}

export async function createPudgePool(input: {userId:string; projectId:string; packId:string; version:number;
  address:string; recoveryAddress:string; budgetCkb:number; allocationCkb:number}) {
  const [address,recoveryAddress] = await Promise.all([pudgeAddress(input.address),pudgeAddress(input.recoveryAddress)]);
  if (address===recoveryAddress || input.allocationCkb>input.budgetCkb) throw new Error('Check the pool addresses and limits.');
  return db.transaction(async tx=>{
    await lockProjectPermission(tx,input.userId,input.projectId,'publish');
    const [pack] = await tx.select().from(trialPacks).where(eq(trialPacks.id,input.packId)).for('update');
    if (pack?.state!=='published' || pack.publishedVersion!==input.version) throw new Error('Choose a currently published trial version.');
    const definition = await readPackVersion(input.packId,input.version,tx);
    if (definition.product.id!==input.projectId) throw new Error('Project permission is required.');
    await tx.insert(pudgePools).values({id:randomUUID(),packId:input.packId,packVersion:input.version,
      address,recoveryAddress,budgetCkb:input.budgetCkb,allocationCkb:input.allocationCkb});
  });
}

export async function reservePudge(input:{sessionId:string; token:string; userId:string; address:string}) {
  const address = await pudgeAddress(input.address);
  return db.transaction(async tx=>{
    const [session] = await tx.select().from(guidedTrialSessions).where(eq(guidedTrialSessions.id,input.sessionId)).for('update');
    if (!session || session.completedAt || !tokenMatches(input.token,session.accessTokenSha256,session.startedAt)) {
      throw new Error('Open an active session to request funding.');
    }
    const [existing] = await tx.select().from(pudgeAllocations).where(eq(pudgeAllocations.sessionId,session.id));
    if (existing) {
      if (existing.testerId===input.userId && existing.address===address) return;
      throw new Error('This session already has a funding request.');
    }
    const [pool] = await tx.select().from(pudgePools).where(and(eq(pudgePools.packId,session.packId),
      eq(pudgePools.packVersion,Number(session.definitionVersion)))).for('update');
    if (!pool || pool.closedAt || pool.address===address || pool.recoveryAddress===address) throw new Error('Funding is unavailable for this address or trial.');
    const allocations = await tx.select().from(pudgeAllocations).where(eq(pudgeAllocations.poolId,pool.id));
    const used = allocations.filter(row=>row.state!=='cancelled').reduce((sum,row)=>sum+row.amountCkb,0);
    const reserved = allocations.filter(row=>row.state==='reserved').reduce((sum,row)=>sum+row.amountCkb,0);
    if (used+pool.allocationCkb>pool.budgetCkb) throw new Error('The funding cap has been reached.');
    if (await pudgeBalance(pool.address)<BigInt(reserved+pool.allocationCkb)*SHANNONS) throw new Error('The pool has insufficient indexed CKB.');
    await tx.insert(pudgeAllocations).values({sessionId:session.id,poolId:pool.id,testerId:input.userId,address,
      amountCkb:pool.allocationCkb,state:'reserved'});
  });
}

export async function managePudgePool(input:{projectId:string;userId:string;poolId:string;
  operation:'pay'|'cancel'|'close'|'recover';sessionId:string;hash:string;index:number}) {
  return db.transaction(async tx=>{
    await lockProjectPermission(tx,input.userId,input.projectId,'publish');
    const [pool] = await tx.select().from(pudgePools).where(eq(pudgePools.id,input.poolId)).for('update');
    if (!pool) throw new Error('Funding pool unavailable.');
    const definition = await readPackVersion(pool.packId,pool.packVersion,tx);
    if (definition.product.id!==input.projectId) throw new Error('Project permission is required.');
    if (input.operation==='recover') {
      if (!pool.closedAt || pool.recoveryTx) throw new Error('Close the pool before recording a sweep.');
      await verifyPudgeTransfer({hash:input.hash,index:0,from:pool.address,to:pool.recoveryAddress,after:pool.closedAt});
      if (await pudgeBalance(pool.address)!==0n) throw new Error('Ordinary CKB cells remain at the pool address.');
      await tx.update(pudgePools).set({recoveryTx:input.hash}).where(eq(pudgePools.id,pool.id));
      return;
    }
    if (pool.closedAt) throw new Error('This funding pool is closed.');
    if (input.operation==='close') {
      const [pending] = await tx.select().from(pudgeAllocations).where(and(eq(pudgeAllocations.poolId,pool.id),eq(pudgeAllocations.state,'reserved')));
      if (pending) throw new Error('Resolve pending reservations before closing this pool.');
      await tx.update(pudgePools).set({closedAt:new Date()}).where(eq(pudgePools.id,pool.id));
      return;
    }
    const [allocation] = await tx.select().from(pudgeAllocations).where(and(
      eq(pudgeAllocations.sessionId,input.sessionId),eq(pudgeAllocations.poolId,pool.id)));
    if (!allocation || allocation.state!=='reserved') throw new Error('That reservation is unavailable.');
    if (allocation.signedPayout) throw new Error('The automatic payout must reconcile before this reservation can change.');
    if (input.operation==='pay') await verifyPudgeTransfer({hash:input.hash,index:input.index,
      from:pool.address,to:allocation.address,after:allocation.reservedAt,amount:BigInt(allocation.amountCkb)*SHANNONS});
    await tx.update(pudgeAllocations).set(input.operation==='pay'
      ? {state:'paid',payoutTx:input.hash,outputIndex:input.index} : {state:'cancelled'})
      .where(eq(pudgeAllocations.sessionId,allocation.sessionId));
  });
}
