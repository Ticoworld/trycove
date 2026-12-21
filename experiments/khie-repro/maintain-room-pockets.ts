import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readdir,readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {eq} from 'drizzle-orm';
import {db} from '../../lib/db';
import {guidedTrialSessions,managedQuotaCellWallets,preparedResources,trialPacks} from '../../lib/schema';

async function runAllocation(allocation:string,mode:'--register'|'--recover-only') {
 await new Promise<void>((resolve,reject)=>{
  const child=spawn(process.execPath,['--import','tsx','experiments/khie-repro/quotacell-provision.ts',mode],{
   env:{...process.env,TRYCOVE_QUOTACELL_ALLOCATION:allocation},stdio:'inherit',windowsHide:true,
  });
  child.once('error',reject);
  child.once('exit',code=>code===0?resolve():reject(new Error('Managed Pocket operation did not finish. Its journal is retained.')));
 });
}

async function main(){
 const packId=process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK;
 const owner=process.env.TRYCOVE_QUOTACELL_OWNER_WALLET??'phase1-pudge-owner';
 const target=Number(process.env.TRYCOVE_QUOTA_CELL_READY_TARGET??'1');
 const budget=Number(process.env.TRYCOVE_QUOTA_CELL_TERMINAL_BUDGET_CKB);
 if(!packId||!process.env.DATABASE_URL||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(owner)||
   !Number.isSafeInteger(target)||target<1||target>10||!Number.isSafeInteger(budget)||budget<134)
  throw new Error('Maintenance requires the managed room, its dedicated owner, PostgreSQL, and explicit inventory limits.');
 const [pack]=await db.select().from(trialPacks).where(eq(trialPacks.id,packId));
 if(!pack?.publishedVersion||pack.state!=='published')throw new Error('Managed room is unavailable.');
 const allocations=await db.select({wallet:managedQuotaCellWallets,resource:preparedResources,finished:guidedTrialSessions.completedAt})
  .from(managedQuotaCellWallets).innerJoin(preparedResources,eq(preparedResources.id,managedQuotaCellWallets.resourceId))
  .leftJoin(guidedTrialSessions,eq(preparedResources.assignedSessionId,guidedTrialSessions.id)).where(eq(preparedResources.packId,packId));
 const root=join(homedir(),'.trycove',owner,'quotacell');
 const files=new Map<string,string>();
 const directories=await readdir(root,{withFileTypes:true}).catch(error=>{
  if(error.code!=='ENOENT')throw error;
  return [];
 });
 for(const directory of directories.filter(entry=>entry.isDirectory())){
  try {
   const {id}=JSON.parse(await readFile(join(root,directory.name,'managed-identity.json'),'utf8'));
   if(typeof id==='string')files.set(id,directory.name);
  } catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
 }
 const now=new Date();
 for(const {wallet,resource,finished} of allocations){
  const allocation=files.get(resource.id);
  if(wallet.recoveredAt)continue;
  if(!allocation)throw new Error('An unrecovered allocation is missing its local journal.');
  if(!wallet.pocket) await runAllocation(allocation,'--register');
  else if(finished||(resource.expiresAt&&resource.expiresAt<=now)||(!resource.assignedSessionId&&resource.packVersion!==pack.publishedVersion))
   await runAllocation(allocation,'--recover-only');
 }
 const ready=allocations.filter(({wallet,resource})=>!wallet.recoveredAt&&!resource.assignedSessionId&&
  resource.packVersion===pack.publishedVersion&&(!wallet.pocket||(resource.enabled&&resource.providerReady&&!resource.retired))).length;
 const count=Math.min(Math.max(0,target-ready),Math.max(0,Math.floor(budget/134)-allocations.length));
 for(let i=0;i<count;i++)await runAllocation('room-'+randomUUID(),'--register');
 console.log(JSON.stringify({previousReady:ready,added:count,terminalCapacityCommittedCkb:(allocations.length+count)*134,budget}));
}

void main().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1);});
