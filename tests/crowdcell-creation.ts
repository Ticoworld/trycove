import {CellInput,HasherCkb,Script,Transaction,numLeToBytes} from '@ckb-ccc/core';
import {crowdCellContracts,pudgeSecpDep} from '../lib/trials/crowdcell-campaign-policy';
import {SHANNONS} from '../lib/trials/pudge-chain';

export const creator=Script.from({hashType:'type',codeHash:'0x'+'11'.repeat(32),args:'0x'+'33'.repeat(20)});
export const other=Script.from({...creator,args:'0x'+'55'.repeat(20)});
const previousOutput={txHash:'0x'+'22'.repeat(32),index:0};
export const deadline=10_500n;
export const tip=10_000n;

export function creation(title='T'.repeat(48),description='D'.repeat(72)) {
  const first=CellInput.from({previousOutput});
  const data=Buffer.alloc(65);
  Buffer.from(creator.hash().slice(2),'hex').copy(data);
  data.writeBigUInt64LE(100n*SHANNONS,32);
  data.writeBigUInt64LE(deadline,40);
  const metadata=Buffer.concat([Buffer.from(numLeToBytes(Buffer.byteLength(title),2)),Buffer.from(title),
    Buffer.from(numLeToBytes(Buffer.byteLength(description),2)),Buffer.from(description),Buffer.from([4])]);
  const bytes=Buffer.concat([data,metadata]);
  const capacity=BigInt(Math.ceil((170+bytes.length)*1.2))*SHANNONS;
  const typeId=new HasherCkb();
  typeId.update(first.toBytes());
  typeId.update(numLeToBytes(0,8));
  return Transaction.from({
    inputs:[first],outputs:[
      {capacity,lock:{hashType:'data2',codeHash:crowdCellContracts.lock.codeHash,args:'0x'+data.subarray(40,48).toString('hex')},
        type:{hashType:'data2',codeHash:crowdCellContracts.campaign.codeHash,args:typeId.digest()+crowdCellContracts.pledgeLock.codeHash.slice(2)}},
      {capacity:494n*SHANNONS-capacity-1_000n,lock:creator},
    ],outputsData:['0x'+bytes.toString('hex'),'0x'],
    cellDeps:[{depType:'code',outPoint:{txHash:crowdCellContracts.campaign.txHash,index:0}},
      {depType:'depGroup',outPoint:{txHash:pudgeSecpDep,index:0}}],
  });
}
