import {z} from 'zod';
import type {GuidedTrialDefinition} from './room-definitions';

const profileSchema=z.object({poolId:z.uuid(),origin:z.url({protocol:/^https$/}),
  admission:z.enum(['account','session']).default('account'),
  policy:z.enum(['transfer','crowdcell-create']).default('transfer'),
  concurrent:z.number().int().min(1).max(10).default(1),
}).strict();

export function recoverableWalletsConfigured() {
  return Boolean(process.env.TRYCOVE_RECOVERABLE_WALLET_PROFILES || process.env.TRYCOVE_FUNDED_KHIE_PACKS?.includes('|'));
}

export function recoverableWalletProfile(definition:GuidedTrialDefinition) {
  if (!definition.preparedResource?.walletOnly || !definition.readiness?.pudge) return null;
  try {
    const profiles=z.record(z.string(),profileSchema).parse(JSON.parse(process.env.TRYCOVE_RECOVERABLE_WALLET_PROFILES || '{}'));
    const entry=(process.env.TRYCOVE_FUNDED_KHIE_PACKS||'').split(',').map(value=>value.trim().split('|'))
      .find(parts=>(parts.length===3||parts.length===6)&&parts[0]===definition.id);
    const profile=profiles[definition.id] ?? (entry ? profileSchema.parse({poolId:entry[1],origin:entry[2],
      admission:entry[3],policy:entry[4],concurrent:entry[5]===undefined?undefined:Number(entry[5])}) : null);
    if(!profile||profile.origin!==new URL(definition.application.url).origin)return null;
    if(profile.policy==='transfer')return definition.readiness.expectedTransfer&&profile.admission==='account'?profile:null;
    return definition.preparedResource.transactionPolicy===profile.policy&&profile.admission==='session'&&
      profile.origin==='https://crowdcell.vercel.app'?profile:null;
  } catch {return null;}
}

/** Every pool this deployment is configured to fund prepared wallets from. */
export function recoverableWalletPools():{packId:string;poolId:string;policy:'transfer'|'crowdcell-create'}[] {
  const pools=new Map<string,{packId:string;poolId:string;policy:'transfer'|'crowdcell-create'}>();
  for(const entry of (process.env.TRYCOVE_FUNDED_KHIE_PACKS||'').split(',')){
    const parts=entry.trim().split('|');
    const parsed=profileSchema.safeParse({poolId:parts[1],origin:parts[2],admission:parts[3],policy:parts[4]});
    if((parts.length===3||parts.length===6)&&parsed.success)pools.set(parts[0],{packId:parts[0],poolId:parsed.data.poolId,policy:parsed.data.policy});
  }
  try {
    const profiles=z.record(z.string(),profileSchema).parse(JSON.parse(process.env.TRYCOVE_RECOVERABLE_WALLET_PROFILES||'{}'));
    for(const [packId,{poolId,policy}] of Object.entries(profiles))pools.set(packId,{packId,poolId,policy});
  } catch { /* A malformed profile already closes its room. */ }
  return [...pools.values()];
}
