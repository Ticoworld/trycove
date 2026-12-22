import {and,eq} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../db';
import {checkProjectPermission,lockProjectPermission} from '../authorization';
import {preparedResources,trialPacks} from '../schema';
import {readPackVersion} from './trial-packs';
import {confirmPlaygroundResource,playgroundApplication} from './playground-apps';

const resourceSchema=z.object({id:z.string().uuid(),label:z.string().trim().min(1).max(100),kind:z.enum(['environment','identity','access']),launchUrl:z.string().url().max(2048)}).strict();
export async function registerPreparedResources(input:{userId:string;projectId:string;packId:string;packVersion?:number;applicationId?:string;enableVerified?:boolean;resources:unknown[]},database=db,verify=confirmPlaygroundResource) {
 const resources=z.array(resourceSchema).min(1).max(100).parse(input.resources);
 if(new Set(resources.map(r=>r.id)).size!==resources.length)throw new Error('Use each access ID only once.');
 for(const resource of resources){
  const url=new URL(resource.launchUrl);
  const local=process.env.NODE_ENV!=='production' && process.env.TRYCOVE_PLAYGROUND_LOCAL==='1' && url.protocol==='http:' && url.hostname==='127.0.0.1';
  if((url.protocol!=='https:'&&!local)||url.username||url.password||url.search||url.hash||/(?:0x)?[0-9a-f]{64}/i.test(decodeURIComponent(resource.launchUrl)+' '+resource.label))throw new Error('Use an HTTPS address without login details, keys, query parameters or fragments.');
  resource.launchUrl=url.href;
 }
 await checkProjectPermission(database,input.userId,input.projectId,'edit');
 const [initialPack]=await database.select().from(trialPacks).where(eq(trialPacks.id,input.packId));
 if(!initialPack||initialPack.state==='closed')throw new Error('This trial is no longer available.');
 const version=input.packVersion ?? initialPack.latestVersion;
 if(!Number.isSafeInteger(version)||version<1||(version!==initialPack.latestVersion&&version!==initialPack.publishedVersion))throw new Error('Choose the live trial or its latest draft, then try again.');
 const definition=await readPackVersion(input.packId,version,database);
  if(definition.product.id!==input.projectId||!definition.preparedResource)throw new Error('Configure test access for this trial first.');
  const applicationId=definition.preparedResource.applicationId;
  if(input.applicationId!==undefined && input.applicationId!==applicationId)throw new Error('Application does not match this trial.');
  if (definition.preparedResource.walletOnly &&
      resources.some(resource=>resource.kind!=='identity' || resource.launchUrl!==new URL(definition.application.url).href))
    throw new Error('Wallet-only access requires identities at the published application URL.');
  const app=applicationId ? playgroundApplication(applicationId) : null;
  if(applicationId && (!app || new URL(definition.application.url).origin!==app.origin || resources.some(r=>new URL(r.launchUrl).origin!==app.origin)))throw new Error('Application origin does not match its configured receiver.');
 const readiness:(boolean|null)[]=resources.map(()=>null);let cursor=0;
 if(applicationId&&input.enableVerified)await Promise.all(Array.from({length:Math.min(4,resources.length)},async()=>{
  while(cursor<resources.length){const index=cursor++;readiness[index]=await verify(applicationId,resources[index].id);}
 }));
 const readyCount=readiness.filter(ready=>ready===true).length;
 return database.transaction(async tx=>{
  await lockProjectPermission(tx,input.userId,input.projectId,'edit');
  const [pack]=await tx.select().from(trialPacks).where(eq(trialPacks.id,input.packId)).for('update');
  if(!pack||pack.state==='closed')throw new Error('This trial is no longer available.');
  if(version!==pack.latestVersion&&version!==pack.publishedVersion)throw new Error('Choose the live trial or its latest draft, then try again.');
  const currentDefinition=await readPackVersion(input.packId,version,tx);
  if(currentDefinition.product.id!==input.projectId||!currentDefinition.preparedResource||currentDefinition.preparedResource.applicationId!==applicationId)throw new Error('The trial version changed. Reload and retry registration.');
  for(const [index,resource] of resources.entries()){
   const [existing]=await tx.select().from(preparedResources).where(eq(preparedResources.id,resource.id)).for('update');
   const ready=readiness[index]??existing?.providerReady??false;
   if(existing){
    let migratable=false;
    try {const old=new URL(existing.launchUrl),next=new URL(resource.launchUrl);migratable=!!applicationId && old.origin===next.origin && old.pathname===next.pathname && !old.hash && [...old.searchParams.keys()].length===1 && /^0x[0-9a-f]{64}$/i.test(old.searchParams.get('pocket')??'');}catch { /* Invalid URLs cannot migrate. */ }
    if(existing.packId!==input.packId||existing.packVersion!==version||existing.kind!==resource.kind||existing.label!==resource.label||(existing.launchUrl!==resource.launchUrl&&!migratable))throw new Error('This access ID is already registered with different details.');
    await tx.update(preparedResources).set({providerReady:ready,launchUrl:resource.launchUrl,...(input.enableVerified && ready && existing.kind==='identity' && !existing.assignedSessionId && !existing.retired?{enabled:true}:{})}).where(eq(preparedResources.id,resource.id));
   } else await tx.insert(preparedResources).values({...resource,packId:input.packId,packVersion:version,enabled:Boolean(input.enableVerified && resource.kind==='identity' && (!applicationId || ready)),providerReady:ready});
  }
  return {count:resources.length,ready:readyCount};
 });
}
