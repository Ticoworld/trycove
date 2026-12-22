import {and,eq} from 'drizzle-orm';
import {db} from '../db';
import {guidedTrialSessions,pudgeAllocations,pudgePools} from '../schema';
import {tokenMatches} from './guided-room-store';
import {readVerifiedPudgeTransfer} from './pudge-chain';

export function fiberFundingChallenge(sessionId: string) {
  return `Trycove Fiber Pudge allocation for room session ${sessionId}`;
}

export async function readFiberAllocation(sessionId: string, userId: string, database:Pick<typeof db,'select'> = db) {
  const [allocation] = await database.select({
    address:pudgeAllocations.address, amountCkb:pudgeAllocations.amountCkb,
    state:pudgeAllocations.state, payoutTx:pudgeAllocations.payoutTx,
    returnTx:pudgeAllocations.returnTx, returnedShannons:pudgeAllocations.returnedShannons,
    reservedAt:pudgeAllocations.reservedAt, returnAddress:pudgePools.address, packId:pudgePools.packId,
  }).from(pudgeAllocations).innerJoin(pudgePools,eq(pudgePools.id,pudgeAllocations.poolId)).where(and(
    eq(pudgeAllocations.sessionId,sessionId),eq(pudgeAllocations.testerId,userId),
  ));
  return allocation;
}

export async function recordFiberReturn(input:{sessionId:string;packId:string;token:string;userId:string;hash:string},
  database=db, verify=readVerifiedPudgeTransfer) {
  return database.transaction(async tx => {
    const [session] = await tx.select().from(guidedTrialSessions).where(eq(guidedTrialSessions.id,input.sessionId)).for('update');
    if (session?.packId !== input.packId || !tokenMatches(input.token,session.accessTokenSha256,session.startedAt)) {
      throw new Error('This private trial is unavailable.');
    }
    const allocation = await readFiberAllocation(input.sessionId,input.userId,tx);
    if (allocation?.state !== 'paid' || allocation.packId !== input.packId) throw new Error('No confirmed Fiber allocation belongs to this account.');
    if (allocation.returnTx === input.hash) return allocation.returnedShannons!;
    if (allocation.returnTx) throw new Error('This allocation already has a verified return.');
    const {capacity} = await verify({hash:input.hash,index:0,from:allocation.address,to:allocation.returnAddress,
      after:allocation.reservedAt,maxFee:1_000_000n});
    await tx.update(pudgeAllocations).set({returnTx:input.hash,returnedShannons:capacity.toString()})
      .where(eq(pudgeAllocations.sessionId,input.sessionId));
    return capacity.toString();
  });
}
