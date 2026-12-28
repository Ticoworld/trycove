import type {Address,ClientPublicTestnet,Transaction} from '@ckb-ccc/core';
import {pudgeAllocationTotals} from './pudge-accounting';

export function assertPudgeSigner(pool:{address:string;closedAt:Date|null}|undefined, signerAddress:string) {
  if (!pool || pool.closedAt || pool.address!==signerAddress) throw new Error('The signer must match the open dedicated Pudge pool.');
}

export function canSendPudge(pool:{hostedRevokedAt:Date|null;hostedExpiresAt:Date|null}, expiresAt:Date, now=Date.now()) {
  return !pool.hostedRevokedAt && now<Math.min(expiresAt.getTime(),pool.hostedExpiresAt?.getTime()??Infinity);
}

export function assertPudgeSpend(pool:{budgetCkb:number;allocationCkb:number}, rows:Parameters<typeof pudgeAllocationTotals>[0],
  exposureCkb=pudgeAllocationTotals(rows).grossAllocatedCkb) {
  if (!Number.isSafeInteger(pool.budgetCkb) || pool.budgetCkb<61 || pool.budgetCkb>100000 ||
    !Number.isSafeInteger(pool.allocationCkb) || pool.allocationCkb<61 || pool.allocationCkb>pool.budgetCkb ||
    rows.some(row=>row.amountCkb!==pool.allocationCkb) ||
    exposureCkb>pool.budgetCkb) {
    throw new Error('Pudge spending exceeds the pool policy.');
  }
}

export async function enforcePudgePayment(payment:Transaction,client:ClientPublicTestnet,source:Address['script'],recipient:Address['script'],amount:bigint) {
  const target=payment.outputs[0];
  if(!target||payment.inputs.length<1||payment.inputs.length>12||payment.outputs.length>2||target.capacity!==amount||
    !target.lock.eq(recipient)||payment.outputs.some((output,index)=>output.type||payment.outputsData[index]!=='0x'||(index>0&&!output.lock.eq(source)))) {
    throw new Error('Pudge payout shape is outside the allowed policy.');
  }
  const inputs=await Promise.all(payment.inputs.map(input=>client.getCell(input.previousOutput)));
  let inputCapacity=0n;
  for (const cell of inputs) {
    if (!cell || cell.cellOutput.type || cell.outputData !== '0x' || !cell.cellOutput.lock.eq(source)) {
      throw new Error('Pudge payout requires ordinary cells from the dedicated signer.');
    }
    inputCapacity += cell.cellOutput.capacity;
  }
  const fee=inputCapacity-payment.outputs.reduce((total,output)=>total+output.capacity,0n);
  if(fee<=0n||fee>1_000_000n) throw new Error('Pudge payout exceeds the fee policy.');
}
