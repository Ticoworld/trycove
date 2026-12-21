import {Script,Transaction,type Cell,type ClientPublicTestnet} from '@ckb-ccc/core';
import {z} from 'zod';

const policyCode = '0xd03e5921d5499f74ee734d48e51915a0b996840de1bcfc6a6703007ad810714e';
const policyLock = Script.from({
  codeHash:'0x3b521cc4b552f109d092d8cc468a8048acb53c5952dbe769d2b2f9cf6e47f7f1',hashType:'data1',args:'0x',
});
const protectedCode = '0x5123908965c711b0ffd8aec642f1ede329649bda1ebdca6bd24124d3796f768a';
const paymentWitness = /^0x51434131010[01]0000$/;
const grantSchema = z.object({
  pocket:z.string().regex(/^0x[0-9a-f]{64}$/),
  recipient:z.string().regex(/^0x[0-9a-f]{40}$/),
}).strict();
export type QuotaCellWalletGrant = z.infer<typeof grantSchema>;
const grantMapSchema = z.record(z.string(),grantSchema);

export function configuredQuotaCellGrant(resourceId:string) {
  const configured = grantMapSchema.parse(
    JSON.parse(process.env.TRYCOVE_QUOTACELL_WALLET_GRANTS ?? '{}'),
  );
  return Object.hasOwn(configured,resourceId) ? configured[resourceId] : undefined;
}

function check(valid:unknown):asserts valid {
  if (!valid) throw new Error('Transaction is outside the assigned QuotaCell payment grant.');
}

export async function verifyQuotaCellPayment(
  client:ClientPublicTestnet,
  transaction:Transaction,
  source:Script,
  grant:QuotaCellWalletGrant,
  maxSpend:bigint,
  maxFee:bigint,
) {
  // Only the delegated payment shape can use the QuotaCell grant. Pocket
  // contracts, deployment scripts and mutable state are verified again by CKB.
  check(transaction.inputs.length >= 3 && transaction.inputs.length <= 32 &&
    transaction.outputs.length === 4 && transaction.outputsData.length === 4 && transaction.witnesses.length === transaction.inputs.length);
  const points = transaction.inputs.map(input => input.previousOutput);
  check(new Set(points.map(point => point.toHex())).size === points.length);
  const live = await Promise.all(points.map(point => client.getCellLive(point,true)));
  check(live.every((cell):cell is Cell => cell !== undefined));
  const [policy,actor,...funds] = live;
  const [nextPolicy,protectedChange,payout,actorChange] = transaction.outputs;
  const type = policy.cellOutput.type;
  check(type?.codeHash === policyCode && type.hashType === 'data2' && type.hash() === grant.pocket &&
    policy.cellOutput.lock.eq(policyLock) && nextPolicy.type?.eq(type) && nextPolicy.lock.eq(policyLock) &&
    nextPolicy.capacity === policy.cellOutput.capacity);
  const fundLock = Script.from({codeHash:protectedCode,hashType:'data1',args:grant.pocket});
  check(actor.cellOutput.lock.eq(source) && !actor.cellOutput.type && actor.outputData === '0x' &&
    funds.every(cell => cell.cellOutput.lock.eq(fundLock) && !cell.cellOutput.type && cell.outputData === '0x'));
  check(protectedChange.lock.eq(fundLock) && payout.lock.eq(Script.from({...source,args:grant.recipient})) &&
    actorChange.lock.eq(source) && transaction.outputs.slice(1).every(output => !output.type) &&
    transaction.outputsData.slice(1).every(data => data === '0x'));
  check(payout.capacity >= 6_100_000_000n && payout.capacity <= maxSpend &&
    funds.reduce((total,cell) => total+cell.cellOutput.capacity,0n) === protectedChange.capacity+payout.capacity);
  const fee = actor.cellOutput.capacity-actorChange.capacity;
  check(fee > 0n && fee <= maxFee);
  const witness = transaction.getWitnessArgs(1);
  check(witness?.inputType && paymentWitness.test(witness.inputType) &&
    witness.lock === '0x'+'00'.repeat(65) && !witness.outputType &&
    transaction.witnesses.every((value,index) => index === 1 || value === '0x'));
}
