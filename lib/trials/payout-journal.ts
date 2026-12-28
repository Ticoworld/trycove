import {Transaction, hexFrom, type Hex, type OutPoint} from '@ckb-ccc/core';
import {and, asc, eq, gt, isNotNull, isNull, lte, or} from 'drizzle-orm';
import {db} from '../db';
import {guidedTrialSessions, preparedResources, pudgeAllocations, pudgePools, recoverableTrialWallets} from '../schema';
import {assertPudgeSigner, assertPudgeSpend, canSendPudge} from './pudge-worker-policy';
import {readPublicTrialPack} from './trial-packs';
import {payoutWindowMs} from './pudge-funding';
import {recoverablePoolExposure} from './pudge-accounting';
import {recoverableWalletProfile} from './recoverable-wallet-profile';

export const payoutWakeChannel = 'trycove_payout_ready';
const SHANNONS = 100_000_000n;
export type PayoutTarget = {address: string; amount: bigint; reservedAt: Date};
export type PayoutChain = {
  address: string;
  checkNetwork(): Promise<unknown>;
  balance(): Promise<bigint>;
  /** `held` are the cells other unconfirmed payouts already spend. */
  prepare(target: PayoutTarget, held: OutPoint[]): Promise<Transaction>;
  validate(payment: Transaction, target: PayoutTarget): Promise<void>;
  inspect(hash: Hex): Promise<{status: string; confirmations: number}>;
  submit(payment: Transaction): Promise<Hex>;
  verify(hash: Hex, target: PayoutTarget): Promise<unknown>;
};

/** Every usable pool cell is inside another payout. The next confirmation frees its change. */
export class PoolCellsBusy extends Error {}

export type PayoutStep = {state: 'idle' | 'review' | 'expired' | 'prepared' | 'submitted' | 'waiting' | 'reconciled'; hash?: Hex};

/**
 * Only this transaction may advance a pool. Signed bytes commit in a prior transaction before submission.
 * Naming a session advances that payout alone, so several can confirm at once. New payouts are always prepared
 * under the pool lock. Following a signed one locks only its own row.
 */
export function advancePayout(config: {poolId: string; expiresAt: Date; sessionId?: string}, chain: PayoutChain, database = db): Promise<PayoutStep> {
  return database.transaction(async tx => {
    const own = config.sessionId ? and(eq(pudgeAllocations.poolId, config.poolId), eq(pudgeAllocations.sessionId, config.sessionId)) : undefined;
    const [signed] = own ? await tx.select({sessionId: pudgeAllocations.sessionId}).from(pudgeAllocations)
      .where(and(own, eq(pudgeAllocations.state, 'reserved'), isNotNull(pudgeAllocations.signedPayout))).for('update') : [];
    const poolRow = tx.select().from(pudgePools).where(eq(pudgePools.id, config.poolId));
    const [pool] = signed ? await poolRow : await poolRow.for('update');
    assertPudgeSigner(pool, chain.address);
    const expired=signed?[]:await tx.select({sessionId:recoverableTrialWallets.sessionId}).from(recoverableTrialWallets)
      .innerJoin(preparedResources,eq(preparedResources.id,recoverableTrialWallets.resourceId))
      .innerJoin(guidedTrialSessions,eq(guidedTrialSessions.id,recoverableTrialWallets.sessionId))
      .innerJoin(pudgeAllocations,eq(pudgeAllocations.sessionId,recoverableTrialWallets.sessionId))
      .where(and(eq(pudgeAllocations.poolId,pool.id),eq(pudgeAllocations.state,'reserved'),isNull(pudgeAllocations.signedPayout),
        or(lte(preparedResources.expiresAt,new Date()),isNotNull(guidedTrialSessions.completedAt))));
    for(const row of expired)await tx.update(pudgeAllocations).set({state:'cancelled'}).where(eq(pudgeAllocations.sessionId,row.sessionId));
    const allocations = await tx.select().from(pudgeAllocations).where(eq(pudgeAllocations.poolId, pool.id))
      .orderBy(asc(pudgeAllocations.reservedAt));
    const reservations = allocations.filter(row => row.state === 'reserved');
    const pending = reservations.find(row => row.signedPayout && (!config.sessionId || row.sessionId === config.sessionId));
    const sendAllowed = () => canSendPudge(pool, config.expiresAt);
    if (!pending && !sendAllowed()) return {state: 'expired'};
    if (!reservations.some(row => !config.sessionId || row.sessionId === config.sessionId)) return {state: 'idle'};
    await chain.checkNetwork();
    if (pending?.signedPayout) {
      const target = {address: pending.address, amount: BigInt(pending.amountCkb) * SHANNONS, reservedAt: pending.reservedAt};
      const payment = Transaction.fromBytes(pending.signedPayout);
      const hash = payment.hash();
      await chain.validate(payment, target);
      const status = await chain.inspect(hash);
      if (status.status === 'committed' && status.confirmations >= 6) {
        await chain.verify(hash, target);
        await tx.update(pudgeAllocations).set({state: 'paid', payoutTx: hash, outputIndex: 0, signedPayout: null})
          .where(eq(pudgeAllocations.sessionId, pending.sessionId));
        return {state: 'reconciled', hash};
      }
      if (status.status === 'unknown' && sendAllowed()) {
        // A prepared wallet that closed first is still swept back in full, so finishing this
        // payment frees the pool. Holding it would block every later tester behind it.
        const [managed]=await tx.select({resourceId:recoverableTrialWallets.resourceId})
          .from(recoverableTrialWallets).where(eq(recoverableTrialWallets.sessionId,pending.sessionId));
        if(!managed){
          const [session] = await tx.select({startedAt:guidedTrialSessions.startedAt,completedAt:guidedTrialSessions.completedAt})
            .from(guidedTrialSessions).where(eq(guidedTrialSessions.id,pending.sessionId));
          if (!session || session.completedAt || Date.now() >= session.startedAt.getTime()+payoutWindowMs) return {state:'review',hash};
        }
        const sent = await chain.submit(payment);
        if (sent !== hash) throw new Error('The chain returned a different payout hash.');
        return {state: 'submitted', hash};
      }
      return {state: 'waiting', hash};
    }
    const room = await readPublicTrialPack(pool.packId, tx);
    if (room?.pack.state !== 'published' || room.pack.publishedVersion !== pool.packVersion) return {state: 'review'};
    const recoverable=recoverableWalletProfile(room.definition)?.poolId===pool.id;
    const exposure=recoverable?recoverablePoolExposure(allocations):null;
    assertPudgeSpend(pool,allocations,exposure?Math.max(exposure.outstandingCkb,exposure.dailyCkb):undefined);
    const [allocation] = await tx.select({sessionId: pudgeAllocations.sessionId, address: pudgeAllocations.address,
      amountCkb: pudgeAllocations.amountCkb, reservedAt: pudgeAllocations.reservedAt})
      .from(pudgeAllocations).innerJoin(guidedTrialSessions, eq(guidedTrialSessions.id, pudgeAllocations.sessionId))
      .leftJoin(recoverableTrialWallets,eq(recoverableTrialWallets.sessionId,pudgeAllocations.sessionId))
      .leftJoin(preparedResources,eq(preparedResources.id,recoverableTrialWallets.resourceId))
      .where(and(eq(pudgeAllocations.poolId, pool.id), own, eq(pudgeAllocations.state, 'reserved'), isNull(pudgeAllocations.signedPayout),
        gt(guidedTrialSessions.startedAt, new Date(Date.now() - payoutWindowMs)), isNull(guidedTrialSessions.completedAt),
        or(isNull(recoverableTrialWallets.resourceId),gt(preparedResources.expiresAt,new Date()))))
      .orderBy(asc(pudgeAllocations.reservedAt)).limit(1);
    if (!allocation) return {state: 'review'};
    const balance = await chain.balance();
    if (balance > BigInt(pool.budgetCkb + pool.changeReserveCkb + 1) * SHANNONS) {
      throw new Error('Dedicated balance exceeds the pool budget, approved change reserve and fee margin.');
    }
    if (balance < BigInt(allocation.amountCkb + pool.changeReserveCkb) * SHANNONS) return {state:'review'};
    if (!sendAllowed()) return {state: 'expired'};
    const target = {address: allocation.address, amount: BigInt(allocation.amountCkb) * SHANNONS, reservedAt: allocation.reservedAt};
    const held = reservations.flatMap(row => row.signedPayout ? Transaction.fromBytes(row.signedPayout).inputs.map(input => input.previousOutput) : []);
    const payment = await chain.prepare(target, held).catch(error => {
      if (error instanceof PoolCellsBusy) return null;
      throw error;
    });
    if (!payment) return {state: held.length ? 'waiting' : 'review'};
    if (payment.inputs.some(input => held.some(outPoint => input.previousOutput.eq(outPoint)))) throw new Error('A payout reused a held pool cell.');
    await chain.validate(payment, target);
    if (!sendAllowed()) return {state: 'expired'};
    await tx.update(pudgeAllocations).set({signedPayout: hexFrom(payment.toBytes())})
      .where(eq(pudgeAllocations.sessionId, allocation.sessionId));
    return {state: 'prepared', hash: payment.hash()};
  });
}
