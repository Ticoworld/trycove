import {createHash,randomUUID} from 'node:crypto';
import {ClientPublicTestnet,SignerCkbPrivateKey,Transaction} from '@ckb-ccc/core';
import {and,eq} from 'drizzle-orm';
import {db} from '../db';
import {preparedResources,quotaCellApprovals,temporaryWalletRequests} from '../schema';
import {CampaignPolicyError,verifyCrowdCellCreation} from './crowdcell-campaign-policy';
import {checkPudge,inspectPudgeTransaction,PUDGE_RPC_URL} from './pudge-chain';
import {recoverableWalletForSigning} from './recoverable-wallet';

/** The approval or the wallet lease no longer covers this transaction. Asking again will not help. */
export class CampaignSigningClosed extends Error {}
/** Pudge did not answer in time. The same request is safe to repeat. */
export class PudgeUnavailable extends Error {}

/** 503 tells the wallet page to repeat the request. Anything else is a final answer. */
export function campaignErrorStatus(error:unknown) {
  return error instanceof PudgeUnavailable?503:error instanceof CampaignSigningClosed?403:400;
}

const client=new ClientPublicTestnet({url:PUDGE_RPC_URL,timeout:8000,fallbacks:[]});
const encode=(value:unknown)=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?`0x${v.toString(16)}`:v);
const digest=(value:unknown)=>createHash('sha256').update(encode(value)).digest('hex');
const inFlight=['committed','pending','proposed'];

async function openLease(database:Pick<typeof db,'select'>,resourceId:string,sessionId:string,transaction:string,lock:boolean) {
  const resources=database.select().from(preparedResources).where(and(eq(preparedResources.id,resourceId),eq(preparedResources.assignedSessionId,sessionId)));
  const [resource]=await (lock?resources.for('update'):resources);
  if(!resource?.expiresAt||resource.expiresAt<=new Date()||resource.retired)throw new CampaignSigningClosed('Temporary wallet access has expired.');
  const approvals=database.select().from(quotaCellApprovals).where(and(eq(quotaCellApprovals.sessionId,sessionId),
    eq(quotaCellApprovals.kind,'payment'),eq(quotaCellApprovals.state,'approved')));
  const [approval]=await (lock?approvals.for('update'):approvals);
  if(!approval||approval.unsignedTransaction!==transaction)
    throw new CampaignSigningClosed('Approve this exact campaign transaction in Trycove first.');
}

/**
 * Sign one approved campaign and journal it before anyone sees the signature.
 * Pudge is consulted before any row is locked, so a slow node cannot hold the wallet or hide the approval.
 */
export async function signApprovedCampaign(input:{sessionId:string;resourceId:string;transaction:Transaction}) {
  const {sessionId,resourceId,transaction:unsigned}=input;
  const approved=unsigned.toHex();
  const transactionDigest=digest(approved),requestKey=digest([sessionId,resourceId,transactionDigest]);
  const journaled=async(database:Pick<typeof db,'select'>)=>{
    const [existing]=await database.select().from(temporaryWalletRequests).where(eq(temporaryWalletRequests.sessionId,sessionId));
    if(existing&&(existing.requestKey!==requestKey||existing.state!=='completed'||!existing.signedTransaction))
      throw new CampaignSigningClosed('This session already has a reserved or rejected signing request.');
    return existing?.signedTransaction ?? null;
  };
  await openLease(db,resourceId,sessionId,approved,false);
  const earlier=await journaled(db);
  if(earlier)return {transaction:JSON.parse(earlier),replayed:true};
  const wallet=await recoverableWalletForSigning(resourceId);
  if(!wallet)throw new CampaignSigningClosed('Temporary wallet access is unavailable.');
  let signed:Transaction;
  try{
    const signer=new SignerCkbPrivateKey(client,wallet.privateKey);
    const [owner]=await Promise.all([signer.getRecommendedAddressObj(),checkPudge()]);
    await verifyCrowdCellCreation(client,unsigned,owner.script);
    signed=await signer.signOnlyTransaction(unsigned.clone());
    if(signed.hash()!==unsigned.hash())throw new CampaignPolicyError('Campaign transaction changed during signing.');
    await client.estimateCycles(signed);
  }catch(error){
    if(error instanceof CampaignPolicyError)throw error;
    throw new PudgeUnavailable('Pudge is slow to answer. Trycove will try the same transaction again.');
  }
  const serialized=encode(signed);
  return db.transaction(async tx=>{
    await openLease(tx,resourceId,sessionId,approved,true);
    const now=new Date();
    const [saved]=await tx.insert(temporaryWalletRequests).values({id:randomUUID(),resourceId,sessionId,requestKey,transactionDigest,
      state:'completed',signedTransaction:serialized,completedAt:now}).onConflictDoNothing().returning({id:temporaryWalletRequests.id});
    if(saved)return {transaction:JSON.parse(serialized)};
    return {transaction:JSON.parse((await journaled(tx))!),replayed:true};
  });
}

/** Finish sending the approved transaction. The hash is fixed at approval, so repeating this cannot create a second campaign. */
export async function submitApprovedCampaign(input:{sessionId:string;resourceId:string;transaction:Transaction}) {
  const hash=input.transaction.hash();
  const status=()=>inspectPudgeTransaction(hash).catch(()=>{throw new PudgeUnavailable('Pudge is slow to answer. Trycove will check again.');});
  const before=await status();
  if(inFlight.includes(before.status))return {hash,state:before.status};
  const signed=Transaction.from((await signApprovedCampaign(input)).transaction);
  if(signed.hash()!==hash)throw new CampaignSigningClosed('The signed campaign did not match the approved hash.');
  try{await client.sendTransaction(signed);}
  catch{
    // CrowdCell may have sent the same bytes a moment earlier.
    const after=await status();
    if(!inFlight.includes(after.status))throw new PudgeUnavailable('Pudge has not accepted the campaign yet. Trycove will send the same transaction again.');
    return {hash,state:after.status};
  }
  return {hash,state:'submitted'};
}
