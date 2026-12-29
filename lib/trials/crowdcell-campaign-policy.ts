import {HasherCkb,Script,Transaction,bytesFrom,numLeToBytes,type ClientPublicTestnet,type Hex} from '@ckb-ccc/core';
import {SHANNONS} from './pudge-chain';

// CrowdCell 8034d12, deployment/deployed-contracts-testnet.json.
export const crowdCellContracts={
  campaign:{codeHash:'0xd50ca43249515bb0ebe8534f4d7f74520e4fb7c1163d488c288672ffd7e7a8f5',
    txHash:'0x8ffc8f88be667072ca06e89127444be41029baabae30306d8247c11dd6f1c799'},
  lock:{codeHash:'0xd975780a890b817303a5414167ce235c041a9e63bb5e85f764acc71209fd02a3',
    txHash:'0x1ea89700f68f672f950cd43bb764bf7148039d7c8151dad04922437d33d21504'},
  pledgeLock:{codeHash:'0xc28d8042a1cf39d02db0cbc769a26faad80b39563c2d2de40536ddb66ae3a525',
    txHash:'0x53d7d6447fb21b4da1e211a48a4fb2d5ceafd510ec88c966666b08085708bf1e'},
} as const;

export const crowdCellCreationLimits={
  titleBytes:48,descriptionBytes:72,capacityCkb:432,allocationCkb:494,maxFee:1_000_000n,
} as const;
/** The transaction itself is outside the approved shape. Any other failure while checking one is worth retrying. */
export class CampaignPolicyError extends Error {}

export const pudgeSecpDep='0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37';

export function crowdCellCampaignId(hash:Hex) {return `${hash}_0`;}

/** Blocks, at roughly eight to ten seconds each. */
export function checkCrowdCellDeadline(deadline:bigint,tip:bigint) {
  if(deadline<tip+400n||deadline>tip+86_400n)
    throw new CampaignPolicyError('Set the deadline to about two hours from now, then submit again.');
}

export function inspectCrowdCellCreation(transaction:Transaction,creator:Script,tip?:bigint) {
  const campaign=transaction.outputs[0];
  if(transaction.version!==0n||transaction.inputs.length<1||transaction.inputs.length>8||
     transaction.inputs.some(input=>input.since!==0n)||transaction.outputs.length<1||transaction.outputs.length>2||
     transaction.outputs.length!==transaction.outputsData.length||transaction.headerDeps.length)
    throw new CampaignPolicyError('Campaign creation must use ordinary wallet inputs and one campaign output.');
  const data=Buffer.from(bytesFrom(transaction.outputsData[0]));
  if(data.length<71||'0x'+data.subarray(0,32).toString('hex')!==creator.hash()||
    data.subarray(48,65).some(Boolean))throw new CampaignPolicyError('Campaign owner or initial state is invalid.');
  const goal=data.readBigUInt64LE(32);
  if(goal<100n*SHANNONS||goal>100_000n*SHANNONS)
    throw new CampaignPolicyError('Set the goal between 100 and 100,000 CKB, then submit again.');
  const deadline=data.readBigUInt64LE(40);
  if(tip!==undefined)checkCrowdCellDeadline(deadline,tip);
  const titleLength=data.readUInt16LE(65);
  const descriptionOffset=67+titleLength;
  if(titleLength<1||titleLength>crowdCellCreationLimits.titleBytes||descriptionOffset+3>data.length)
    throw new CampaignPolicyError('Use a shorter title, then submit again.');
  const descriptionLength=data.readUInt16LE(descriptionOffset);
  const categoryOffset=descriptionOffset+2+descriptionLength;
  if(descriptionLength>crowdCellCreationLimits.descriptionBytes)
    throw new CampaignPolicyError('Use a shorter description, then submit again.');
  if(categoryOffset+1!==data.length||data[categoryOffset]<1||data[categoryOffset]>8)
    throw new CampaignPolicyError('Pick a category and skip Vellum identity, then submit again.');
  const decode=new TextDecoder('utf-8',{fatal:true});
  const title=decode.decode(data.subarray(67,descriptionOffset));
  decode.decode(data.subarray(descriptionOffset+2,categoryOffset));
  if(!title.trim())throw new CampaignPolicyError('Add a title, then submit again.');
  const typeId=new HasherCkb();
  typeId.update(transaction.inputs[0].toBytes());
  typeId.update(numLeToBytes(0,8));
  const typeArgs=typeId.digest()+crowdCellContracts.pledgeLock.codeHash.slice(2);
  const capacity=BigInt(Math.ceil((170+data.length)*1.2))*SHANNONS;
  if(!campaign.type||!campaign.type.eq(Script.from({codeHash:crowdCellContracts.campaign.codeHash,hashType:'data2',args:typeArgs}))||
    !campaign.lock.eq(Script.from({codeHash:crowdCellContracts.lock.codeHash,hashType:'data2',
      args:'0x'+data.subarray(40,48).toString('hex')}))||campaign.capacity!==capacity||
    capacity>BigInt(crowdCellCreationLimits.capacityCkb)*SHANNONS)
    throw new CampaignPolicyError('Campaign contract, type ID, or committed capacity did not match the approved profile.');
  const change=transaction.outputs[1];
  if(change&&(change.type||!change.lock.eq(creator)||transaction.outputsData[1]!=='0x'||change.capacity<61n*SHANNONS))
    throw new CampaignPolicyError('Campaign change must stay in the prepared wallet.');
  if(transaction.cellDeps.length!==2||
    !transaction.cellDeps.some(dep=>dep.depType==='code'&&dep.outPoint.txHash===crowdCellContracts.campaign.txHash&&dep.outPoint.index===0n)||
    !transaction.cellDeps.some(dep=>dep.depType==='depGroup'&&dep.outPoint.txHash===pudgeSecpDep&&dep.outPoint.index===0n))
    throw new CampaignPolicyError('Campaign or Pudge wallet dependencies did not match the approved profile.');
  return {capacity,deadline,title,goal};
}

export async function verifyCrowdCellCreation(client:ClientPublicTestnet,transaction:Transaction,creator:Script) {
  const tip=await client.getTip();
  const campaign=inspectCrowdCellCreation(transaction,creator,tip);
  const cells=await Promise.all(transaction.inputs.map(input=>client.getCellLive(input.previousOutput,true)));
  let inputs=0n;
  for(const cell of cells){
    if(!cell)throw new Error('Pudge has not listed a campaign input yet.');
    if(cell.cellOutput.type||cell.outputData!=='0x'||!cell.cellOutput.lock.eq(creator))
      throw new CampaignPolicyError('A campaign input is outside the prepared ordinary wallet.');
    inputs+=cell.cellOutput.capacity;
  }
  const fee=inputs-transaction.outputs.reduce((total,output)=>total+output.capacity,0n);
  if(fee<=0n||fee>crowdCellCreationLimits.maxFee)throw new CampaignPolicyError('The campaign fee exceeds the approved limit.');
  return {...campaign,fee};
}
