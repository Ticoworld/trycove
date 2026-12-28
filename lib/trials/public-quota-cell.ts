import {createHmac,timingSafeEqual} from 'node:crypto';
import {preparedResources} from '../schema';
import {managedPocketLimit,pocketWorkingCkb} from './managed-pocket-wallet';

export function quotaCellReceiverOrigin() {
 const configured=process.env.TRYCOVE_QUOTA_CELL_RECEIVER_ORIGIN;
 try {
  const url=new URL(configured??'');
  if(url.protocol==='https:'&&url.origin===configured)return url.origin;
 } catch { /* No public admission without an exact HTTPS receiver. */ }
 return null;
}

export function publicQuotaCell(packId:string) {
 return process.env.TRYCOVE_CONTROLLED_FUNDING==='1'&&process.env.TRYCOVE_PUBLIC_QUOTA_CELL==='1'&&
  process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK===packId&&Boolean(quotaCellReceiverOrigin())&&
  /^[a-f0-9]{64}$/i.test(process.env.TRYCOVE_MANAGED_WALLET_KEY??'');
}

export function quotaCellDailyCapitalAdmissions() {
 return Math.floor(managedPocketLimit('TRYCOVE_QUOTA_CELL_DAILY_CAPITAL_CKB',pocketWorkingCkb)/pocketWorkingCkb);
}

function handoffCapability(sessionId:string,resourceId:string,origin:string) {
 return createHmac('sha256',Buffer.from(process.env.TRYCOVE_MANAGED_WALLET_KEY!,'hex'))
  .update(JSON.stringify(['quotacell-handoff-v1',sessionId,resourceId,origin])).digest('base64url');
}

export function quotaCellHandoffUrl(resource:typeof preparedResources.$inferSelect,pocket:string) {
 const origin=quotaCellReceiverOrigin();
 if(!origin||!resource.assignedSessionId||!publicQuotaCell(resource.packId))return null;
 const url=new URL(resource.launchUrl);
 if(url.origin!==origin)return null;
 url.searchParams.set('pocket',pocket);
 url.hash=new URLSearchParams({
  trycovePack:resource.packId,
  trycoveSession:resource.assignedSessionId,
  trycoveWallet:handoffCapability(resource.assignedSessionId,resource.id,origin),
 }).toString();
 return url.href;
}

export function matchesQuotaCellCapability(resource:typeof preparedResources.$inferSelect,origin:string,capability:string) {
 if(!resource.assignedSessionId||!publicQuotaCell(resource.packId)||origin!==quotaCellReceiverOrigin()||
  new URL(resource.launchUrl).origin!==origin||!/^[A-Za-z0-9_-]{43}$/.test(capability))return false;
 return timingSafeEqual(Buffer.from(capability),Buffer.from(handoffCapability(resource.assignedSessionId,resource.id,origin)));
}
