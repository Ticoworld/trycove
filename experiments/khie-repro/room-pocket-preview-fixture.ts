import {and,eq,isNull} from 'drizzle-orm';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {readFile} from 'node:fs/promises';
import {ClientPublicTestnet,SignerCkbPrivateKey} from '@ckb-ccc/core';
import {db} from '../../lib/db';
import {managedQuotaCellWallets,preparedResources,projects,trialPacks} from '../../lib/schema';
import {sealManagedWallet} from '../../lib/trials/managed-pocket-wallet';
import {pudgeBalance} from '../../lib/trials/pudge-chain';
import {readPackVersion,saveTrialDraft,setTrialPackState} from '../../lib/trials/trial-packs';

async function main(){
 const pack=process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK;
 const origin=process.env.TRYCOVE_POCKET_PREVIEW_ORIGIN;
 const revision=process.env.TRYCOVE_POCKET_PREVIEW_REVISION;
 const hosted=process.env.DATABASE_URL;
 const expectedDatabase=process.env.TRYCOVE_POCKET_PREVIEW_DATABASE;
 if(!pack||!origin||!revision||!/^[0-9a-f]{40}$/.test(revision)||
   (hosted ? !expectedDatabase||new URL(hosted).host+new URL(hosted).pathname!==expectedDatabase : !process.env.TRYCOVE_PGLITE_PATH))
   throw new Error('An explicitly isolated Pocket preview database and receiver are required.');
 const url=new URL('/app',origin);
 if(url.protocol!=='https:'||url.origin!==origin)throw new Error('Set the exact HTTPS receiver origin.');
 const product=pack+'-product';
 await db.insert(projects).values({id:product,name:'QuotaCell',description:'Prepared Pudge Pocket qualification.',sourceUrl:'https://github.com/Ticoworld/QuotaCell',revision,observedAt:new Date()}).onConflictDoNothing();
 const [existing]=await db.select().from(trialPacks).where(eq(trialPacks.id,pack));
 const input={
  id:pack,productId:product,description:'Pay 61 testnet CKB from a prepared Pocket and verify the receipt.',
  prerequisites:['Use a browser on the prepared Pudge testnet session.'],
  application:{name:'QuotaCell',url:url.href,network:'CKB Pudge Testnet',version:revision},
  request:{kind:'builder-declared',text:'Verify one bounded delegate payment through Trycove.'},
  tasks:[{id:'pay',title:'Make the prepared payment',instructions:'Open the prepared Pocket. Pair the Trycove temporary wallet. Confirm the 61 CKB payment, then return to verify it here.',observe:['A confirmed delegated payment.']}],
  safety:['Use the prepared identity on Pudge testnet. Never share a private key.'],
  preparedResource:{description:'A funded Pocket with one payment and its preapproved recipient.',allocationMinutes:60,applicationId:'quotacell-playground',launchLabel:'Open prepared Pocket'},
 };
 const draft=existing??await saveTrialDraft(input,db);
 if(!existing)await setTrialPackState(pack,draft.latestVersion,'published',db);
 const replace=process.env.TRYCOVE_POCKET_PREVIEW_REPLACE_RESOURCE;
 if(replace){
  if(!hosted||!existing?.publishedVersion||!/^[0-9a-f-]{36}$/i.test(replace))throw new Error('Receiver replacement requires an isolated hosted room and one explicit unassigned allocation.');
  await db.transaction(async tx=>{
   const [room]=await tx.select().from(trialPacks).where(eq(trialPacks.id,pack)).for('update');
   if(!room?.publishedVersion||room.state!=='published')throw new Error('The isolated room is unavailable.');
   const previous=await readPackVersion(pack,room.publishedVersion,tx);
   const [resource]=await tx.select().from(preparedResources).where(and(eq(preparedResources.id,replace),
    eq(preparedResources.packId,pack),eq(preparedResources.packVersion,room.publishedVersion),
    eq(preparedResources.retired,false),isNull(preparedResources.assignedSessionId))).for('update');
   if(!resource||resource.launchUrl!==previous.application.url)throw new Error('The allocation is assigned or does not match its published receiver.');
   if(previous.application.url===url.href&&previous.application.version===revision)return;
   const writer=tx as unknown as typeof db;
   const next=await saveTrialDraft(input,writer,undefined,{mode:'edit'});
   await setTrialPackState(pack,next.latestVersion,'published',writer);
   await tx.update(preparedResources).set({packVersion:next.latestVersion,launchUrl:url.href}).where(eq(preparedResources.id,replace));
  });
 }
 const sourcePath=process.env.TRYCOVE_POCKET_PREVIEW_SOURCE;
 const identityFile=process.env.TRYCOVE_POCKET_PREVIEW_IDENTITY_FILE;
 if(hosted&&sourcePath&&identityFile)await moveReadyPocket(sourcePath,identityFile,pack,draft.latestVersion,url.href);
 console.log(JSON.stringify({pack,path:'/trials/rooms/'+pack}));
}

async function moveReadyPocket(sourcePath:string,identityFile:string,packId:string,packVersion:number,launchUrl:string) {
 const {id,key}=JSON.parse(await readFile(identityFile,'utf8')) as {id:string;key:string};
 if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error('Expected a locally journaled managed identity.');
 const delegate=new SignerCkbPrivateKey(new ClientPublicTestnet(),key);
 const delegateAddress=await delegate.getRecommendedAddress();
 const source=new PGlite(sourcePath);
 try {
  const local=drizzle(source);
  const [row]=await local.select({wallet:managedQuotaCellWallets,resource:preparedResources}).from(managedQuotaCellWallets)
   .innerJoin(preparedResources,eq(preparedResources.id,managedQuotaCellWallets.resourceId)).where(eq(managedQuotaCellWallets.resourceId,id));
  if(row?.resource.packId!==packId||row.resource.assignedSessionId||row.wallet.recoveredAt||!row.wallet.pocket||
    !row.wallet.recipient||row.wallet.delegateAddress!==delegateAddress)throw new Error('The source Pocket is not an unassigned managed allocation.');
  const [prior]=await db.select({id:preparedResources.id}).from(preparedResources).where(eq(preparedResources.id,id));
  if(prior)return;
  if(await pudgeBalance(delegateAddress)!==6_200_000_000n)throw new Error('The isolated delegate fee allocation changed.');
  const sealedKey=sealManagedWallet(id,key);
  // Disable allocation on the old host before enabling it on the new one.
  const [disabled]=await local.update(preparedResources).set({enabled:false,retired:true,providerReady:false})
   .where(and(eq(preparedResources.id,id),isNull(preparedResources.assignedSessionId))).returning({id:preparedResources.id});
  if(!disabled)throw new Error('The source allocation was claimed during transfer.');
  await db.transaction(async tx=>{
   await tx.insert(preparedResources).values({id,packId,packVersion,label:row.resource.label,kind:'identity',launchUrl,enabled:true,providerReady:true});
   await tx.insert(managedQuotaCellWallets).values({resourceId:id,pocket:row.wallet.pocket,recipient:row.wallet.recipient,delegateAddress,sealedKey});
  });
  console.log(JSON.stringify({resourceId:id,pocket:row.wallet.pocket,delegateAddress}));
 } finally {await source.close();}
}

void main().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1);});
