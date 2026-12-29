import {createHmac} from 'node:crypto';
import {eq,lte,sql} from 'drizzle-orm';
import {db} from '../db';
import {trialResourceClaimLimits,preparedResources} from '../schema';

export const TRIAL_RESOURCE_CLAIM_LIMIT=1;
export const TRIAL_RESOURCE_CLAIM_WINDOW_MS=10*60_000;
// Refused starts cost no turn, so this only stops one connection hammering the pool. Phones on one carrier can share an address.
export const TRIAL_START_ATTEMPT_LIMIT=20;
export const TRIAL_START_ATTEMPT_WINDOW_MS=60_000;

export function trialClaimConnection(incoming:Pick<Headers,'get'>) {
 const clientIpHeader=process.env.VERCEL==='1'?'x-vercel-forwarded-for':'x-nf-client-connection-ip';
 return incoming.get(clientIpHeader)?.trim() || (process.env.NODE_ENV!=='production'?'local-development':'');
}

const bucket=(ip:string,packId:string,secret:string)=>createHmac('sha256',secret).update(`${packId}\n${ip}`).digest('hex');

/** When this connection may start again, if its turn is used up. */
export async function trialTurnReturnsAt(ip:string,packId:string,secret:string,database:Pick<typeof db,'select'>=db) {
 const [row]=await database.select().from(trialResourceClaimLimits).where(eq(trialResourceClaimLimits.bucketKey,bucket(ip,packId,secret)));
 return row&&new Date(row.windowStartedAt.getTime()+TRIAL_RESOURCE_CLAIM_WINDOW_MS);
}

export async function consumeTrialResourceClaim(ip:string,packId:string,secret:string,
 database:Pick<typeof db,'transaction'>=db,now=new Date(),provisionClaimLimit?:number,windowMs=TRIAL_RESOURCE_CLAIM_WINDOW_MS) {
 if(secret.length<32)throw new Error('Trial claim throttling is not configured.');
 const bucketKey=bucket(ip,packId,secret);
 const cutoff=new Date(now.getTime()-windowMs);
 return database.transaction(async tx=>{
  const configured=Number(process.env.TRYCOVE_RESOURCE_CLAIM_LIMIT ?? TRIAL_RESOURCE_CLAIM_LIMIT);
  const requested=Number.isInteger(configured)&&configured>=1&&configured<=100?configured:TRIAL_RESOURCE_CLAIM_LIMIT;
  let limit=provisionClaimLimit ?? requested;
  if (provisionClaimLimit===undefined) {
   const [pool]=await tx.select({size:sql<number>`count(*)::int`}).from(preparedResources).where(eq(preparedResources.packId,packId));
   limit=Math.min(requested,Math.max(1,Math.floor(Number(pool.size)/3)));
  }
  await tx.delete(trialResourceClaimLimits).where(lte(trialResourceClaimLimits.windowStartedAt,new Date(now.getTime()-24*60*60_000)));
  const [claim]=await tx.insert(trialResourceClaimLimits).values({bucketKey,windowStartedAt:now,attempts:1})
   .onConflictDoUpdate({target:trialResourceClaimLimits.bucketKey,set:{
    windowStartedAt:sql`CASE WHEN ${trialResourceClaimLimits.windowStartedAt} <= ${cutoff} THEN ${now} ELSE ${trialResourceClaimLimits.windowStartedAt} END`,
    attempts:sql`CASE WHEN ${trialResourceClaimLimits.windowStartedAt} <= ${cutoff} THEN 1 ELSE LEAST(${trialResourceClaimLimits.attempts}+1,${limit+1}) END`,
   }}).returning({attempts:trialResourceClaimLimits.attempts});
  return claim.attempts<=limit;
 });
}

/** Counted for every try, admitted or not. */
export function trialStartAttemptAllowed(ip:string,packId:string,secret:string,database:Pick<typeof db,'transaction'>=db,now=new Date()) {
 return consumeTrialResourceClaim(ip,`${packId}\nattempts`,secret,database,now,TRIAL_START_ATTEMPT_LIMIT,TRIAL_START_ATTEMPT_WINDOW_MS);
}
