import {describe,expect,it} from 'vitest';
import {inspectCrowdCellCreation,verifyCrowdCellCreation} from '../lib/trials/crowdcell-campaign-policy';
import {crowdCellGuide} from '../lib/trials/crowdcell-campaign-room';
import {SHANNONS} from '../lib/trials/pudge-chain';
import {creation,creator,deadline,other,tip} from './crowdcell-creation';

describe('CrowdCell campaign creation policy',()=>{
  it('accepts the exact public frontend shape at the 432 CKB byte limit',()=>{
    expect(inspectCrowdCellCreation(creation(),creator,tip)).toMatchObject({capacity:432n*SHANNONS,deadline});
    expect(inspectCrowdCellCreation(creation('🚀'.repeat(12),'é'.repeat(36)),creator,tip).capacity).toBe(432n*SHANNONS);
  });
  it('accepts the description testers are given to copy',()=>{
    expect(()=>inspectCrowdCellCreation(creation(undefined,crowdCellGuide.sample),creator,tip)).not.toThrow();
  });
  it('tells testers limits that hold in English and in Chinese',()=>{
    const [title,description]=crowdCellGuide.fields.slice(0,2).map(([,value])=>value.match(/\d+/g)!.map(Number));
    expect([title,description]).toEqual([[48,16],[72,24]]);
    expect(()=>inspectCrowdCellCreation(creation('A'.repeat(title[0]),'A'.repeat(description[0])),creator,tip)).not.toThrow();
    expect(()=>inspectCrowdCellCreation(creation('众'.repeat(title[1]),'众'.repeat(description[1])),creator,tip)).not.toThrow();
    expect(()=>inspectCrowdCellCreation(creation('众'.repeat(title[1]+1)),creator,tip)).toThrow('Use a shorter title');
    expect(()=>inspectCrowdCellCreation(creation(undefined,'众'.repeat(description[1]+1)),creator,tip)).toThrow('Use a shorter description');
  });
  it('rejects overlong metadata, another owner, and a deadline that is too close',()=>{
    expect(()=>inspectCrowdCellCreation(creation('🚀'.repeat(13),''),creator,tip)).toThrow(/shorter title/);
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
