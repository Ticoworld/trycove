import {Transaction, hexFrom, type Hex} from '@ckb-ccc/core';
import {and, asc, eq, gt, isNull} from 'drizzle-orm';
import {db} from '../db';
import {guidedTrialSessions, pudgeAllocations, pudgePools} from '../schema';
import {assertPudgeSigner, assertPudgeSpend, canSendPudge} from './pudge-worker-policy';
import {readPublicTrialPack} from './trial-packs';
import {payoutWindowMs} from './pudge-funding';

export const payoutWakeChannel = 'trycove_payout_ready';
const SHANNONS = 100_000_000n;
export type PayoutTarget = {address: string; amount: bigint; reservedAt: Date};
export type PayoutChain = {
  address: string;
  checkNetwork(): Promise<unknown>;
  balance(): Promise<bigint>;
  prepare(target: PayoutTarget): Promise<Transaction>;
  validate(payment: Transaction, target: PayoutTarget): Promise<void>;
  inspect(hash: Hex): Promise<{status: string; confirmations: number}>;
  submit(payment: Transaction): Promise<Hex>;
  verify(hash: Hex, target: PayoutTarget): Promise<unknown>;
};

export type PayoutStep = {state: 'idle' | 'review' | 'expired' | 'prepared' | 'submitted' | 'waiting' | 'reconciled'; hash?: Hex};

/** Only this transaction may advance a pool. Signed bytes commit in a prior transaction before submission. */
export function advancePayout(config: {poolId: string; expiresAt: Date}, chain: PayoutChain, database = db): Promise<PayoutStep> {
  return database.transaction(async tx => {
    const [pool] = await tx.select().from(pudgePools).where(eq(pudgePools.id, config.poolId)).for('update');
    assertPudgeSigner(pool, chain.address);
    const allocations = await tx.select().from(pudgeAllocations).where(eq(pudgeAllocations.poolId, pool.id))
      .orderBy(asc(pudgeAllocations.reservedAt));
    const reservations = allocations.filter(row => row.state === 'reserved');
    const pending = reservations.find(row => row.signedPayout);
    const sendAllowed = () => canSendPudge(pool, config.expiresAt);
    if (!pending && !sendAllowed()) return {state: 'expired'};
    if (!reservations.length) return {state: 'idle'};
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
        const [session] = await tx.select({startedAt:guidedTrialSessions.startedAt,completedAt:guidedTrialSessions.completedAt})
          .from(guidedTrialSessions).where(eq(guidedTrialSessions.id,pending.sessionId));
        if (!session || session.completedAt || Date.now() >= session.startedAt.getTime()+payoutWindowMs) return {state:'review',hash};
        const sent = await chain.submit(payment);
        if (sent !== hash) throw new Error('The chain returned a different payout hash.');
        return {state: 'submitted', hash};
      }
      return {state: 'waiting', hash};
    }
    assertPudgeSpend(pool, allocations);
    const room = await readPublicTrialPack(pool.packId, tx);
    if (room?.pack.state !== 'published' || room.pack.publishedVersion !== pool.packVersion) return {state: 'review'};
    const [allocation] = await tx.select({sessionId: pudgeAllocations.sessionId, address: pudgeAllocations.address,
      amountCkb: pudgeAllocations.amountCkb, reservedAt: pudgeAllocations.reservedAt})
      .from(pudgeAllocations).innerJoin(guidedTrialSessions, eq(guidedTrialSessions.id, pudgeAllocations.sessionId))
      .where(and(eq(pudgeAllocations.poolId, pool.id), eq(pudgeAllocations.state, 'reserved'),
        gt(guidedTrialSessions.startedAt, new Date(Date.now() - payoutWindowMs)), isNull(guidedTrialSessions.completedAt)))
      .orderBy(asc(pudgeAllocations.reservedAt)).limit(1);
    if (!allocation) return {state: 'review'};
    const balance = await chain.balance();
    if (balance > BigInt(pool.budgetCkb + pool.changeReserveCkb + 1) * SHANNONS) {
      throw new Error('Dedicated balance exceeds the pool budget, approved change reserve and fee margin.');
    }
    if (balance < BigInt(allocation.amountCkb + pool.changeReserveCkb) * SHANNONS) return {state:'review'};
    if (!sendAllowed()) return {state: 'expired'};
    const target = {address: allocation.address, amount: BigInt(allocation.amountCkb) * SHANNONS, reservedAt: allocation.reservedAt};
    const signed = await chain.prepare(target);
    await chain.validate(signed, target);
    if (!sendAllowed()) return {state: 'expired'};
    await tx.update(pudgeAllocations).set({signedPayout: hexFrom(signed.toBytes())})
      .where(eq(pudgeAllocations.sessionId, allocation.sessionId));
    return {state: 'prepared', hash: signed.hash()};
  });
}
