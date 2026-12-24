'use server';

import {revalidatePath} from 'next/cache';
import {ClientPublicTestnet,SignerCkbPublicKey,verifyMessageCkbSecp256k1} from '@ckb-ccc/core';
import {z} from 'zod';
import {requireUser} from '@/lib/authorization';
import {fiberFundingChallenge,recordFiberReturn} from '@/lib/trials/fiber-allocation';
import {pudgeFundingEnabled,reservePudge} from '@/lib/trials/pudge-funding';
import {inspectPudgeTransaction,PUDGE_RPC_URL,txHash} from '@/lib/trials/pudge-chain';
import {readPrivateTrial} from '@/lib/trials/private-trial-access';
import {controlledFunding,fundedParticipant,trialAccountAccess} from '@/lib/trials/funded-admission';

async function access(packId:string, sessionId:string) {
  if (!pudgeFundingEnabled() || packId !== process.env.TRYCOVE_FIBER_TRIAL_PACK || !/^[A-Za-z0-9_-]{16,40}$/.test(sessionId)) {
    throw new Error('Managed Fiber funding is unavailable.');
  }
  const user = await requireUser();
  const ownership=await readPrivateTrial(packId,sessionId);
  if (!ownership) throw new Error('Open the private Trial Room first.');
  return {userId:user.id,token:ownership.token,path:`/trials/rooms/${packId}/sessions/${sessionId}/fiber`};
}

export async function requestFiberAllocation(packId:string, sessionId:string, publicKey:string, signature:string) {
  const {userId, token, path} = await access(packId,sessionId);
  if(controlledFunding()&&(!await fundedParticipant()||!await trialAccountAccess(sessionId,true)))
    throw new Error('An invited, account-owned trial is required for new funding.');
  const proof = z.string().regex(/^0x[0-9a-f]{130}$/i).parse(signature);
  const client = new ClientPublicTestnet({url:PUDGE_RPC_URL,fallbacks:[]});
  const key = z.string().regex(/^0x0[23][0-9a-f]{64}$/i).parse(publicKey);
  if (!verifyMessageCkbSecp256k1(fiberFundingChallenge(sessionId),proof,key)) throw new Error('The browser wallet proof did not match this session.');
  const address = await new SignerCkbPublicKey(client,key).getRecommendedAddress();
  await reservePudge({sessionId, token, userId, address, fiberPackId:packId});
  revalidatePath(path);
  return address;
}

export async function confirmFiberReturn(packId:string, sessionId:string, hash:string) {
  const {userId, token, path} = await access(packId,sessionId);
  const parsed = txHash.parse(hash);
  const receipt = await inspectPudgeTransaction(parsed);
  if (receipt.confirmations < 6) return null;
  const capacity = await recordFiberReturn({packId,sessionId,token,userId,hash:parsed});
  revalidatePath(path);
  return capacity;
}
