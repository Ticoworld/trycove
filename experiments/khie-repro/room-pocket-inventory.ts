import {and,count,eq,isNull,sql} from 'drizzle-orm';
import {db} from '../../lib/db';
import {guidedTrialSessions,managedQuotaCellWallets,preparedResources,trialPacks} from '../../lib/schema';
import {readPackVersion} from '../../lib/trials/trial-packs';
import {managedPocketLimit,pocketTerminalCkb,pocketWorkingCkb,sealManagedWallet,usesManagedPocket} from '../../lib/trials/managed-pocket-wallet';
import {checkPudge} from '../../lib/trials/pudge-chain';

export async function reserveRoomPocket(input:{resourceId:string;delegateAddress:string;privateKey:string},
  database=db, verifyNetwork=checkPudge) {
 const packId=process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK;
 const budget=Number(process.env.TRYCOVE_QUOTA_CELL_TERMINAL_BUDGET_CKB);
 if(!packId||!Number.isSafeInteger(budget)||budget<134)throw new Error('Set the managed room and an explicit lifetime terminal-capacity budget.');
 await verifyNetwork();
 return database.transaction(async tx=>{
  const [pack]=await tx.select().from(trialPacks).where(eq(trialPacks.id,packId)).for('update');
  if(!pack?.publishedVersion||pack.state!=='published')throw new Error('Managed Pocket room is not published.');
  const definition=await readPackVersion(packId,pack.publishedVersion,tx);
  if(!usesManagedPocket(packId,definition.preparedResource?.applicationId))throw new Error('The published room is not configured for managed QuotaCell.');
  const url=new URL(definition.application.url);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new Error('The managed Pocket room requires a plain HTTPS receiver URL.');
  const [existing]=await tx.select().from(managedQuotaCellWallets).where(eq(managedQuotaCellWallets.resourceId,input.resourceId));
  if(existing){
   if(existing.delegateAddress!==input.delegateAddress)throw new Error('The persisted allocation belongs to another delegate.');
   return existing;
  }
  const [{value,active}]=await tx.select({value:count(),active:sql<number>`count(*) filter (where ${isNull(managedQuotaCellWallets.recoveredAt)})`.mapWith(Number)}).from(managedQuotaCellWallets).innerJoin(preparedResources,
   eq(preparedResources.id,managedQuotaCellWallets.resourceId)).where(eq(preparedResources.packId,packId));
  if((value+1)*pocketTerminalCkb>budget)throw new Error('The room has reached its terminal-capacity budget.');
  const committed=(value-active)*pocketTerminalCkb+(active+1)*pocketWorkingCkb;
  if(committed>managedPocketLimit('TRYCOVE_QUOTA_CELL_COMMITTED_CAPITAL_CKB',budget+pocketWorkingCkb-pocketTerminalCkb))
   throw new Error('The room has reached its committed-capital budget.');
  await tx.insert(preparedResources).values({id:input.resourceId,packId,packVersion:pack.publishedVersion,
   label:'Prepared QuotaCell Pocket',kind:'identity',launchUrl:url.href,enabled:false});
  const [saved]=await tx.insert(managedQuotaCellWallets).values({resourceId:input.resourceId,
   sealedKey:sealManagedWallet(input.resourceId,input.privateKey),delegateAddress:input.delegateAddress}).returning();
  return saved;
 });
}

export async function publishRoomPocket(resourceId:string,grant:{pocket:string;recipient:string}) {
 return db.transaction(async tx=>{
  const [resource]=await tx.select().from(preparedResources).where(eq(preparedResources.id,resourceId)).for('update');
  const [wallet]=await tx.select().from(managedQuotaCellWallets).where(eq(managedQuotaCellWallets.resourceId,resourceId)).for('update');
  if(!resource||!wallet || wallet.recoveredAt || (wallet.pocket && (wallet.pocket!==grant.pocket||wallet.recipient!==grant.recipient)))
   throw new Error('The Pocket no longer matches its inventory record.');
  await tx.update(managedQuotaCellWallets).set(grant).where(eq(managedQuotaCellWallets.resourceId,resourceId));
  if(!resource.assignedSessionId&&!resource.retired)await tx.update(preparedResources).set({enabled:true,providerReady:true}).where(eq(preparedResources.id,resourceId));
 });
}

export async function retireRoomPocket(resourceId:string) {
 const [before]=await db.select().from(preparedResources).where(eq(preparedResources.id,resourceId));
 if(!before)throw new Error('Managed resource not found.');
 return db.transaction(async tx=>{
  // Claim and wallet signing locate the session first. Match their lock order.
  const [session]=before.assignedSessionId ? await tx.select().from(guidedTrialSessions)
   .where(eq(guidedTrialSessions.id,before.assignedSessionId)).for('update') : [];
  const [resource]=await tx.select().from(preparedResources).where(eq(preparedResources.id,resourceId)).for('update');
  if(!resource||before.assignedSessionId!==resource.assignedSessionId)throw new Error('Assignment changed. Retry recovery.');
  if(resource.assignedSessionId&&!session?.completedAt&&(!resource.expiresAt||resource.expiresAt>new Date()))
   throw new Error('This Pocket still belongs to an active tester.');
  await tx.update(preparedResources).set({enabled:false,retired:true,expiresAt:resource.assignedSessionId?new Date():null}).where(eq(preparedResources.id,resourceId));
 });
}

export async function recordRoomPocketRecovery(resourceId:string,pocket:string) {
 await db.update(managedQuotaCellWallets).set({recoveredAt:new Date()}).where(and(
  eq(managedQuotaCellWallets.resourceId,resourceId),eq(managedQuotaCellWallets.pocket,pocket),
 ));
}
