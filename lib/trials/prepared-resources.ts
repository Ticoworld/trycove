import {minutesUntil,nextUtcDay,type StartRefusal} from './start-refusal';
import {and,eq,exists,inArray,isNotNull,isNull,sql} from 'drizzle-orm';
import {db} from '../db';
import {guidedTrialSessions,managedQuotaCellWallets,preparedResources,pudgeAllocations,recoverableTrialWallets,trialPacks,trialPackVersions} from '../schema';
import {createHash} from 'node:crypto';
import {DefinitionSchema,type GuidedTrialDefinition} from './room-definitions';
import {tokenMatches} from './guided-room-store';
import {confirmPlaygroundResource,playgroundApplication,provisionPlaygroundIdentity} from './playground-apps';
import {configuredTemporaryWalletKeys,managedPocketLimit,managedWalletReady,usesManagedPocket} from './managed-pocket-wallet';
import {trialAdmissionsPaused} from './admissions';
import {publicQuotaCell,quotaCellDailyCapitalAdmissions,quotaCellReceiverOrigin} from './public-quota-cell';
import {recoverableWalletProfile} from './recoverable-wallet-profile';

function walletOnlyInventory(definition:GuidedTrialDefinition) {
 if (!definition.preparedResource?.walletOnly) return undefined;
 return and(eq(preparedResources.kind,'identity'),eq(preparedResources.launchUrl,new URL(definition.application.url).href),
  inArray(preparedResources.id,[...configuredTemporaryWalletKeys().keys()]));
}

const readyManagedPocket=(database:Pick<typeof db,'select'>)=>exists(database.select({id:managedQuotaCellWallets.resourceId})
 .from(managedQuotaCellWallets).where(and(eq(managedQuotaCellWallets.resourceId,preparedResources.id),
 isNotNull(managedQuotaCellWallets.pocket),isNull(managedQuotaCellWallets.recoveredAt))));

// The session and pack-version rows serialize claims, including retries and expiry.
/** Why no managed Pocket can be handed out right now, if its daily or simultaneous limit is reached. */
export async function managedPocketRefusal(packId:string,database:Pick<typeof db,'select'>,now=new Date()):Promise<StartRefusal|null> {
 const day=new Date(now);day.setUTCHours(0,0,0,0);
 const active=sql`${preparedResources.expiresAt} > ${now.toISOString()} and ${managedQuotaCellWallets.recoveredAt} is null`;
 const [used]=await database.select({
  daily:sql<number>`count(*) filter (where ${preparedResources.admittedAt} >= ${day.toISOString()})`.mapWith(Number),
  active:sql<number>`count(*) filter (where ${active})`.mapWith(Number),
  nextMs:sql<number>`coalesce(extract(epoch from min(${preparedResources.expiresAt}) filter (where ${active}))*1000,0)`.mapWith(Number),
 }).from(managedQuotaCellWallets).innerJoin(preparedResources,eq(preparedResources.id,managedQuotaCellWallets.resourceId))
  .where(eq(preparedResources.packId,packId));
 const daily=Math.min(managedPocketLimit('TRYCOVE_QUOTA_CELL_DAILY_ADMISSIONS',10),publicQuotaCell(packId)?quotaCellDailyCapitalAdmissions():Infinity);
 if(used.daily>=daily)return {reason:'day',places:daily||undefined,opensAt:nextUtcDay(now).toISOString()};
 const places=managedPocketLimit('TRYCOVE_QUOTA_CELL_CONCURRENT_ADMISSIONS',2);
 return used.active>=places?{reason:'full',places,waitMinutes:used.nextMs?minutesUntil(new Date(used.nextMs),now.getTime()):undefined}:null;
}

export async function claimPreparedResource(sessionId:string, packId:string, token:string, database:Pick<typeof db,'transaction'>=db, verify=confirmPlaygroundResource) {
 return database.transaction(async tx=>{
  const [session]=await tx.select().from(guidedTrialSessions).where(and(eq(guidedTrialSessions.id,sessionId),eq(guidedTrialSessions.packId,packId))).for('update');
  if(!session || session.completedAt || !tokenMatches(token,session.accessTokenSha256,session.startedAt)) return null;
  if(createHash('sha256').update(session.definitionSnapshot).digest('hex')!==session.definitionSha256)return null;
  const parsed=DefinitionSchema.safeParse(JSON.parse(session.definitionSnapshot));
  if(!parsed.success || !parsed.data.preparedResource)return null;
  const version=Number(session.definitionVersion), minutes=parsed.data.preparedResource.allocationMinutes;
  if(!Number.isSafeInteger(version)||version<1)return null;
  const applicationId=parsed.data.preparedResource.applicationId;
  const managed=usesManagedPocket(packId,applicationId);
  if(managed) await tx.select({id:trialPacks.id}).from(trialPacks).where(eq(trialPacks.id,packId)).for('update');
  await tx.select().from(trialPackVersions).where(and(eq(trialPackVersions.packId,packId),eq(trialPackVersions.version,version))).for('update');
  const now=new Date();
  // Keep expired allocations attached until a builder confirms external reset.
  // A retry must never silently assign a second identity or environment.
  const [existing]=await tx.select().from(preparedResources).where(eq(preparedResources.assignedSessionId,sessionId)).for('update');
  if(existing)return existing.expiresAt && existing.expiresAt>now ? existing : null;
  if(trialAdmissionsPaused())return null;
  if(publicQuotaCell(packId)&&(!managed||new URL(parsed.data.application.url).origin!==quotaCellReceiverOrigin()))return null;
  if(managed&&await managedPocketRefusal(packId,tx,now))return null;
  const [available]=await tx.select().from(preparedResources).where(and(eq(preparedResources.packId,packId),eq(preparedResources.packVersion,version),eq(preparedResources.enabled,true),eq(preparedResources.retired,false),isNull(preparedResources.assignedSessionId),applicationId ? eq(preparedResources.providerReady,true) : undefined,managed ? readyManagedPocket(tx) : undefined,walletOnlyInventory(parsed.data))).limit(1).for('update');
  if(!available){
   if(!applicationId||managed)return null;
   const app=playgroundApplication(applicationId);
   if(!app?.provisionPacks.includes(packId) || new URL(parsed.data.application.url).origin!==app.origin)return null;
   const provisioned=await provisionPlaygroundIdentity({applicationId,packId,packVersion:version,sessionId,minutes});
   if(!provisioned || provisioned.launchUrl!==new URL(parsed.data.application.url).href ||
    !await verify(applicationId,provisioned.id) || provisioned.expiresAt<=new Date())return null;
   const [assigned]=await tx.insert(preparedResources).values({...provisioned,packId,packVersion:version,
    label:'Prepared test identity',kind:'identity',assignedSessionId:sessionId,providerReady:true,
    retired:true,enabled:false}).onConflictDoNothing().returning();
   return assigned??null;
  }
  if(managed && (available.launchUrl!==new URL(parsed.data.application.url).href || !await managedWalletReady(available.id,tx)))return null;
  if(applicationId&&!managed){
   const application=playgroundApplication(applicationId);
   let origin=''; try {origin=new URL(available.launchUrl).origin;} catch { /* Invalid stored URL fails closed. */ }
   if(!application || origin!==application.origin || !await verify(applicationId,available.id)){
    await tx.update(preparedResources).set({providerReady:false}).where(eq(preparedResources.id,available.id));
    return null;
   }
  }
  const [assigned]=await tx.update(preparedResources).set({assignedSessionId:sessionId,expiresAt:new Date(now.getTime()+minutes*60000),
   ...(managed?{admittedAt:now}:{}),...(available.kind==='identity'?{retired:true,enabled:false}:{})}).where(eq(preparedResources.id,available.id)).returning();
  return assigned;
 });
}

export async function getPreparedResource(sessionId:string, packId:string, token:string, database=db) {
 const [session]=await database.select().from(guidedTrialSessions).where(and(eq(guidedTrialSessions.id,sessionId),eq(guidedTrialSessions.packId,packId)));
 if(!session || !tokenMatches(token,session.accessTokenSha256,session.startedAt))return null;
 const version=Number(session.definitionVersion);
 let integrated=true, provision=false,managed=false,recoverable=false;
 let inventory:ReturnType<typeof walletOnlyInventory>;
 try {
  const parsed=DefinitionSchema.safeParse(JSON.parse(session.definitionSnapshot));
  if (parsed.success) inventory=walletOnlyInventory(parsed.data);
  integrated=!parsed.success || !!parsed.data.preparedResource?.applicationId;
  recoverable=parsed.success&&Boolean(recoverableWalletProfile(parsed.data));
  const id=parsed.success && parsed.data.preparedResource?.applicationId;
  managed=usesManagedPocket(packId,id||undefined);
  if(id && !session.completedAt && createHash('sha256').update(session.definitionSnapshot).digest('hex')===session.definitionSha256){
   const app=playgroundApplication(id);
   provision=!managed && !!app?.provisionPacks.includes(packId) && new URL(parsed.data.application.url).origin===app.origin;
  }
 } catch { /* Fail closed. */ }
 const now=new Date();
 const [assigned]=await database.select().from(preparedResources).where(and(eq(preparedResources.assignedSessionId,sessionId),eq(preparedResources.packId,packId),eq(preparedResources.packVersion,version)));
 const [expiredAssignment]=assigned?.expiresAt && assigned.expiresAt<=now ? [assigned] : [];
 if(recoverable){
  const [wallet]=assigned?await database.select({retiredAt:recoverableTrialWallets.retiredAt,state:pudgeAllocations.state})
    .from(recoverableTrialWallets).innerJoin(pudgeAllocations,eq(pudgeAllocations.sessionId,recoverableTrialWallets.sessionId))
    .where(eq(recoverableTrialWallets.resourceId,assigned.id)):[];
  const active=Boolean(assigned?.expiresAt&&!expiredAssignment&&wallet&&!wallet.retiredAt);
  return {assigned:active&&wallet?.state==='paid'?assigned:null,available:!assigned,
    expired:!!expiredAssignment||Boolean(wallet?.retiredAt),provision:false,pending:active&&wallet?.state==='reserved'};
 }
 const available=await database.select({id:preparedResources.id}).from(preparedResources).where(and(eq(preparedResources.packId,packId),eq(preparedResources.packVersion,version),eq(preparedResources.enabled,true),eq(preparedResources.retired,false),isNull(preparedResources.assignedSessionId),integrated ? eq(preparedResources.providerReady,true) : undefined,managed ? readyManagedPocket(database) : undefined,inventory)).limit(1);
 return {assigned:assigned && assigned.expiresAt && assigned.expiresAt>now ? assigned : null,available:available.length>0 || (!assigned && provision),expired:!!expiredAssignment,provision:provision && !assigned && available.length===0,pending:false};
}
