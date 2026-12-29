import {randomUUID} from 'node:crypto';
import {and, eq, sql} from 'drizzle-orm';
import {checkProjectPermission,lockProjectPermission} from '../authorization';
import {db} from '../db';
import {guidedTrialSessions, pudgeAllocations, pudgePools, trialPacks} from '../schema';
import {tokenMatches} from './guided-room-store';
import {pudgeAddress, pudgeBalance, SHANNONS, verifyPudgeTransfer} from './pudge-chain';
import {readPackVersion} from './trial-packs';
import {pudgeAllocationTotals,recoverablePoolExposure} from './pudge-accounting';
import {trialAdmissionsPaused} from './admissions';
import {DefinitionSchema} from './room-definitions';
import {recoverableWalletProfile,recoverableWalletsConfigured} from './recoverable-wallet-profile';
import {z} from 'zod';

const hostedSlotSchema = z.object({
  poolId:z.uuid(), projectId:z.string().min(1), address:z.string().min(1), recoveryAddress:z.string().min(1),
  maxBudgetCkb:z.number().int().min(61).max(100000), maxAllocationCkb:z.number().int().min(61).max(100000),
  expiresAt:z.iso.datetime(),
});

// Public configuration for one operator-provisioned worker slot. No signing key is accepted here.
export function hostedPudgeSlot(projectId:string, now=Date.now()) {
  try {
    const slot=hostedSlotSchema.parse(JSON.parse(process.env.TRYCOVE_PUDGE_ENROLLMENT_SLOT??''));
    return slot.projectId===projectId && Date.parse(slot.expiresAt)>now && slot.maxAllocationCkb<=slot.maxBudgetCkb ? slot : null;
  } catch {return null;}
}

export function pudgeFundingEnabled() {
  return process.env.TRYCOVE_PUDGE_FUNDING === '1';
}

export function pudgeChangeReserve(packId:string) {
  return packId === process.env.TRYCOVE_FIBER_TRIAL_PACK ? 61 : 0;
}

export async function createPudgePool(input: {userId:string; projectId:string; packId:string; version:number;
  address:string; recoveryAddress:string; budgetCkb:number; allocationCkb:number}, hosted?:{poolId:string;expiresAt:Date}) {
  const [address,recoveryAddress] = await Promise.all([pudgeAddress(input.address),pudgeAddress(input.recoveryAddress)]);
  if (address===recoveryAddress || input.allocationCkb>input.budgetCkb) throw new Error('Check the pool addresses and limits.');
  return db.transaction(async tx=>{
    await lockProjectPermission(tx,input.userId,input.projectId,'publish');
    const [pack] = await tx.select().from(trialPacks).where(eq(trialPacks.id,input.packId)).for('update');
    if (pack?.state!=='published' || pack.publishedVersion!==input.version) throw new Error('Choose a currently published trial version.');
    const definition = await readPackVersion(input.packId,input.version,tx);
    if (definition.product.id!==input.projectId) throw new Error('Project permission is required.');
    await tx.insert(pudgePools).values({id:hosted?.poolId??randomUUID(),packId:input.packId,packVersion:input.version,
      address,recoveryAddress,budgetCkb:input.budgetCkb,allocationCkb:input.allocationCkb,changeReserveCkb:pudgeChangeReserve(input.packId),
      hostedExpiresAt:hosted?.expiresAt});
  });
}

export async function enrollHostedPudgePool(input:{userId:string;projectId:string;packId:string;version:number;budgetCkb:number;allocationCkb:number}) {
  const slot=hostedPudgeSlot(input.projectId);
  if (!slot || !Number.isInteger(input.budgetCkb) || !Number.isInteger(input.allocationCkb) ||
    input.budgetCkb<61 || input.budgetCkb>slot.maxBudgetCkb || input.allocationCkb<61 ||
    input.allocationCkb>Math.min(input.budgetCkb,slot.maxAllocationCkb)) throw new Error('Hosted enrollment is unavailable or outside the approved limits.');
  await checkProjectPermission(db,input.userId,input.projectId,'publish');
  const balance=await pudgeBalance(slot.address);
  const required = input.budgetCkb + pudgeChangeReserve(input.packId);
  if (balance<BigInt(required)*SHANNONS || balance>BigInt(required+1)*SHANNONS)
    throw new Error('The dedicated balance must cover the budget and change reserve, with at most one extra CKB for fees.');
  return createPudgePool({...input,address:slot.address,recoveryAddress:slot.recoveryAddress},
    {poolId:slot.poolId,expiresAt:new Date(slot.expiresAt)});
}

export const payoutWindowMs = 86_400_000;
export class PudgeCapacityUnavailable extends Error {
  constructor(message:string,readonly limit:'day'|'returning'='returning') {super(message);}
}

export async function reservePudge(input:{sessionId:string; token:string; userId:string|null; address:string; fiberPackId?:string},
  database:Pick<typeof db,'transaction'>=db, chain={pudgeAddress,pudgeBalance}, policy:{recoverable?:true}={}) {
  const address = await chain.pudgeAddress(input.address);
  return database.transaction(async tx=>{
    const [session] = await tx.select().from(guidedTrialSessions).where(eq(guidedTrialSessions.id,input.sessionId)).for('update');
    if (!session || session.completedAt || !tokenMatches(input.token,session.accessTokenSha256,session.startedAt)) {
      throw new Error('Open an active session to request funding.');
    }
    const definition=recoverableWalletsConfigured()
      ? DefinitionSchema.safeParse(JSON.parse(session.definitionSnapshot)) : null;
    const recoverable=definition?.success?recoverableWalletProfile(definition.data):null;
    if(Boolean(recoverable)!==Boolean(policy.recoverable))throw new Error('Request funding through the prepared trial wallet.');
    if(!input.userId&&recoverable?.admission!=='session')throw new Error('Funding requires an authorized tester.');
    const managedFiberPack = process.env.TRYCOVE_FIBER_TRIAL_PACK;
    if (session.packId === managedFiberPack && input.fiberPackId !== managedFiberPack) {
      throw new Error('Request funding from the assigned Fiber browser wallet.');
    }
    const [existing] = await tx.select().from(pudgeAllocations).where(eq(pudgeAllocations.sessionId,session.id));
    if (existing) {
      if (existing.testerId===input.userId && existing.address===address) return;
      throw new Error('This session already has a funding request.');
    }
    if (trialAdmissionsPaused()) throw new Error('New funding requests are paused.');
    if (Date.now() >= session.startedAt.getTime() + payoutWindowMs) throw new Error('The funding request window expired.');
    const [pool] = await tx.select().from(pudgePools).where(and(eq(pudgePools.packId,session.packId),
      eq(pudgePools.packVersion,Number(session.definitionVersion)))).for('update');
    if (!pool || pool.closedAt || pool.hostedRevokedAt || (pool.hostedExpiresAt && pool.hostedExpiresAt.getTime()<=Date.now()) || pool.address===address || pool.recoveryAddress===address) throw new Error('Funding is unavailable for this address or trial.');
    if(recoverable&&pool.id!==recoverable.poolId)throw new Error('Funding pool does not match this trial wallet profile.');
    const allocations = await tx.select().from(pudgeAllocations).where(eq(pudgeAllocations.poolId,pool.id));
    if (session.packId === managedFiberPack && allocations.some(row => row.state !== 'cancelled' && row.address === address)) {
      throw new Error('This Fiber wallet has already been allocated funds.');
    }
    const {grossAllocatedCkb:used,reservedCkb:reserved}=pudgeAllocationTotals(allocations);
    const exposure=recoverable?recoverablePoolExposure(allocations):null;
    if ((exposure?Math.max(exposure.dailyCkb,exposure.outstandingCkb):used)+pool.allocationCkb>pool.budgetCkb)
      throw new PudgeCapacityUnavailable('The funding cap has been reached.',
        exposure&&exposure.outstandingCkb+pool.allocationCkb<=pool.budgetCkb?'day':'returning');
    if (await chain.pudgeBalance(pool.address)<BigInt(reserved+pool.allocationCkb+pool.changeReserveCkb)*SHANNONS)
      throw new PudgeCapacityUnavailable('The pool has insufficient indexed CKB.');
    await tx.insert(pudgeAllocations).values({sessionId:session.id,poolId:pool.id,testerId:input.userId,address,
      amountCkb:pool.allocationCkb,state:'reserved'});
    if (process.env.TRYCOVE_PUDGE_EVENT_WAKEUPS === '1' && pool.hostedExpiresAt) {
      await tx.execute(sql`select pg_notify('trycove_payout_ready', '')`);
    }
  });
}

export async function managePudgePool(input:{projectId:string;userId:string;poolId:string;
  operation:'pay'|'cancel'|'close'|'recover'|'revoke';sessionId:string;hash:string;index:number}) {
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
    if (input.operation==='revoke') {
      if (!pool.hostedExpiresAt) throw new Error('Hosted enrollment is unavailable or outside the approved limits.');
      await tx.update(pudgePools).set({hostedRevokedAt:pool.hostedRevokedAt??new Date()}).where(eq(pudgePools.id,pool.id));
      return;
    }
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
