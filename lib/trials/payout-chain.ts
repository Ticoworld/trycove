import {Address,ClientPublicTestnet,SignerCkbPrivateKey,Transaction} from '@ckb-ccc/core';
import {PoolCellsBusy,type PayoutChain} from './payout-journal';
import {checkPudge,inspectPudgeTransaction,PUDGE_RPC_URL,pudgeBalance,SHANNONS,verifyPudgeTransfer} from './pudge-chain';
import {enforcePudgePayment} from './pudge-worker-policy';

const changeRoom=61n*SHANNONS+1_000_000n;

/**
 * Pay from the smallest cell that covers the payout and its change, so testers starting together use different cells.
 * A few cells too small to pay alone are folded into the change, which keeps the pool from filling with them.
 */
export function choosePoolCells<T extends {capacity:bigint}>(cells:readonly T[],amount:bigint):T[]|null {
  const need=amount+changeRoom, sorted=[...cells].sort((a,b)=>a.capacity<b.capacity?-1:a.capacity>b.capacity?1:0);
  const small=sorted.filter(cell=>cell.capacity<need), single=sorted.find(cell=>cell.capacity>=need);
  if(single)return [single,...small.slice(0,4)];
  const chosen:T[]=[];
  let total=0n;
  for(const cell of small.reverse().slice(0,12)){
    chosen.push(cell);
    total+=cell.capacity;
    if(total>=need)return chosen;
  }
  return null;
}

/** Everything one dedicated pool signer may do: prepare, check, send and confirm a payout. */
export async function pudgePayoutChain(key:string):Promise<PayoutChain> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error('Invalid Pudge pool signer.');
  const client = new ClientPublicTestnet({url: PUDGE_RPC_URL, timeout: 8000, fallbacks: []});
  const signer = new SignerCkbPrivateKey(client, key);
  const source = await signer.getRecommendedAddressObj();
  const address = source.toString();
  return {
    address,
    checkNetwork: checkPudge,
    balance: () => pudgeBalance(address),
    async prepare(target, held) {
      const recipient = await Address.fromString(target.address, client);
      const payment = Transaction.from({});
      payment.addOutput({lock: recipient.script, capacity: target.amount});
      const {cells}=await client.findCellsPaged({script:source.script,scriptType:'lock',scriptSearchMode:'exact',
        filter:{scriptLenRange:[0,1],outputDataLenRange:[0,1]}},'asc',100);
      const free=cells.filter(cell=>!held.some(outPoint=>cell.outPoint.eq(outPoint)));
      const chosen=choosePoolCells(free.map(cell=>({cell,capacity:cell.cellOutput.capacity})),target.amount);
      if(!chosen)throw new PoolCellsBusy();
      for(const {cell} of chosen)payment.addInput(cell);
      await payment.completeFeeBy(signer, 2000n);
      return signer.signTransaction(payment);
    },
    async validate(payment, target) {
      const recipient = await Address.fromString(target.address, client);
      await enforcePudgePayment(payment, client, source.script, recipient.script, target.amount);
    },
    inspect: inspectPudgeTransaction,
    submit: payment => client.sendTransaction(payment),
    verify: (hash, target) => verifyPudgeTransfer({hash,index:0,from:address,to:target.address,
      after:target.reservedAt,amount:target.amount}),
  };
}
