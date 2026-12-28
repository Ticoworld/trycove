import {randomBytes,randomUUID} from 'node:crypto';
import {ClientPublicTestnet,SignerCkbPrivateKey} from '@ckb-ccc/core';
import {and,eq,gt,isNull} from 'drizzle-orm';
import {db} from '../db';
import {guidedTrialSessions,preparedResources,pudgeAllocations,pudgePools,recoverableTrialWallets,trialAccountOwners,trialWalletRecoveryHealth} from '../schema';
import {tokenMatches} from './guided-room-store';
import {openManagedWallet,sealManagedWallet} from './managed-pocket-wallet';
import {PUDGE_RPC_URL,SHANNONS} from './pudge-chain';
import {reservePudge} from './pudge-funding';
import {DefinitionSchema} from './room-definitions';
import {recoverableWalletProfile} from './recoverable-wallet-profile';
import {crowdCellCreationLimits} from './crowdcell-campaign-policy';

const recoveryFreshnessMs=70*60_000;

/** Reserve one generated identity and one existing pool allocation together. */
export async function reserveRecoverableWallet(sessionId:string,token:string,
  database:Pick<typeof db,'transaction'>=db,chain?:Parameters<typeof reservePudge>[2]) {
  return database.transaction(async tx=>{
    const [session]=await tx.select().from(guidedTrialSessions).where(eq(guidedTrialSessions.id,sessionId)).for('update');
    if(!session || session.completedAt || !tokenMatches(token,session.accessTokenSha256,session.startedAt)) return false;
    const definition=DefinitionSchema.parse(JSON.parse(session.definitionSnapshot));
    const profile=recoverableWalletProfile(definition);
    const expected=definition.readiness?.expectedTransfer;
    if (!profile || !definition.preparedResource || definition.id!==session.packId) return false;
    const [owner]=await tx.select().from(trialAccountOwners).where(eq(trialAccountOwners.sessionId,sessionId));
    if (!owner&&profile.admission!=='session') return false;
    const [existing]=await tx.select({resourceId:recoverableTrialWallets.resourceId}).from(recoverableTrialWallets)
      .where(eq(recoverableTrialWallets.sessionId,sessionId));
    if (existing) return true;
    const [pool]=await tx.select().from(pudgePools).where(eq(pudgePools.id,profile.poolId)).for('update');
    if(!pool || !pool.hostedExpiresAt || pool.packId!==session.packId || pool.packVersion!==Number(session.definitionVersion))return false;
    if(profile.policy==='transfer'&&(!expected||expected.address!==pool.address||BigInt(expected.shannons)!==61n*SHANNONS||
       BigInt(pool.allocationCkb)*SHANNONS<BigInt(expected.shannons)+61n*SHANNONS+1_000_000n))return false;
    if(profile.policy==='crowdcell-create'){
      if(pool.allocationCkb!==crowdCellCreationLimits.allocationCkb)return false;
      const [health]=await tx.select({checkedAt:trialWalletRecoveryHealth.checkedAt}).from(trialWalletRecoveryHealth)
        .where(eq(trialWalletRecoveryHealth.poolId,pool.id));
      if(!health||health.checkedAt.getTime()<Date.now()-recoveryFreshnessMs)return false;
    }
    if(profile.admission==='session'){
      const active=await tx.select({id:preparedResources.id}).from(preparedResources)
        .innerJoin(recoverableTrialWallets,eq(recoverableTrialWallets.resourceId,preparedResources.id))
        .where(and(eq(preparedResources.packId,session.packId),gt(preparedResources.expiresAt,new Date()),
          isNull(recoverableTrialWallets.retiredAt))).limit(profile.concurrent);
      if(active.length>=profile.concurrent)return false;
    }

    const resourceId=randomUUID();
    const privateKey=`0x${randomBytes(32).toString('hex')}` as const;
    const signer=new SignerCkbPrivateKey(new ClientPublicTestnet({url:PUDGE_RPC_URL,fallbacks:[]}),privateKey);
    await reservePudge({sessionId,token,userId:owner?.userId??null,address:await signer.getRecommendedAddress()},tx,chain,{recoverable:true});
    await tx.insert(preparedResources).values({
      id:resourceId,packId:session.packId,packVersion:Number(session.definitionVersion),kind:'identity',
      label:'Prepared Pudge wallet',launchUrl:new URL(definition.application.url).href,assignedSessionId:sessionId,
      expiresAt:new Date(Date.now()+definition.preparedResource.allocationMinutes*60_000),
    });
    await tx.insert(recoverableTrialWallets).values({resourceId,sessionId,transactionPolicy:profile.policy,
      sealedKey:sealManagedWallet(resourceId,privateKey)});
    return true;
  });
}

export async function recoverableWalletForSigning(resourceId:string,database:Pick<typeof db,'select'>=db) {
  const [wallet]=await database.select({sealedKey:recoverableTrialWallets.sealedKey}).from(recoverableTrialWallets)
    .innerJoin(pudgeAllocations,eq(pudgeAllocations.sessionId,recoverableTrialWallets.sessionId))
    .where(and(eq(recoverableTrialWallets.resourceId,resourceId),eq(pudgeAllocations.state,'paid'),
      isNull(recoverableTrialWallets.retiredAt)));
  return wallet ? {privateKey:openManagedWallet(resourceId,wallet.sealedKey)} : null;
}
