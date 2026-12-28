import {CellInput,HasherCkb,Script,Transaction,numLeToBytes} from '@ckb-ccc/core';
import {describe,expect,it} from 'vitest';
import {crowdCellContracts,inspectCrowdCellCreation,pudgeSecpDep,verifyCrowdCellCreation} from '../lib/trials/crowdcell-campaign-policy';
import {crowdCellGuide} from '../lib/trials/crowdcell-campaign-room';
import {SHANNONS} from '../lib/trials/pudge-chain';

const creator=Script.from({hashType:'type',codeHash:'0x'+'11'.repeat(32),args:'0x'+'33'.repeat(20)});
const other=Script.from({...creator,args:'0x'+'55'.repeat(20)});
const previousOutput={txHash:'0x'+'22'.repeat(32),index:0};
const deadline=10_500n;
const tip=10_000n;

function creation(title='T'.repeat(48),description='D'.repeat(72)) {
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

describe('CrowdCell campaign creation policy',()=>{
  it('accepts the exact public frontend shape at the 432 CKB byte limit',()=>{
    expect(inspectCrowdCellCreation(creation(),creator,tip)).toMatchObject({capacity:432n*SHANNONS,deadline});
    expect(inspectCrowdCellCreation(creation('🚀'.repeat(12),'é'.repeat(36)),creator,tip).capacity).toBe(432n*SHANNONS);
  });
  it('accepts the description testers are given to copy',()=>{
    expect(()=>inspectCrowdCellCreation(creation(undefined,crowdCellGuide.sample),creator,tip)).not.toThrow();
  });
  it('rejects overlong metadata, another owner, and a deadline that is too close',()=>{
    expect(()=>inspectCrowdCellCreation(creation('🚀'.repeat(13),''),creator,tip)).toThrow(/UTF-8/);
    expect(()=>inspectCrowdCellCreation(creation(),other,tip)).toThrow(/owner/);
    expect(()=>inspectCrowdCellCreation(creation(),creator,tip+200n)).toThrow(/deadline/);
  });
  it('rejects a changed type ID, redirected change and a substituted dependency',()=>{
    const changedType=creation();
    changedType.outputs[0].type!.args=`0x${'33'.repeat(64)}`;
    expect(()=>inspectCrowdCellCreation(changedType,creator,tip)).toThrow(/type ID/);
    const redirected=creation();
    redirected.outputs[1].lock=other;
    expect(()=>inspectCrowdCellCreation(redirected,creator,tip)).toThrow(/change/);
    const substituted=creation();
    substituted.cellDeps[1].outPoint.index=1n;
    expect(()=>inspectCrowdCellCreation(substituted,creator,tip)).toThrow(/dependencies/);
  });
  it('requires confirmed ordinary inputs from the assigned wallet and a bounded fee',async()=>{
    function client(capacity:bigint,lock=creator,outputData='0x'){
      return {getTip:async()=>tip,getCellLive:async()=>({cellOutput:{capacity,lock},outputData})} as never;
    }
    await expect(verifyCrowdCellCreation(client(494n*SHANNONS),creation(),creator)).resolves.toMatchObject({fee:1_000n});
    await expect(verifyCrowdCellCreation(client(495n*SHANNONS),creation(),creator)).rejects.toThrow(/fee/);
    await expect(verifyCrowdCellCreation(client(494n*SHANNONS,other),creation(),creator)).rejects.toThrow(/ordinary wallet/);
    await expect(verifyCrowdCellCreation(client(494n*SHANNONS,creator,'0x01'),creation(),creator)).rejects.toThrow(/ordinary wallet/);
  });
});
