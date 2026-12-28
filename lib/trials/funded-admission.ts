import {timingSafeEqual} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {authenticatedUser} from '../authorization';
import {db} from '../db';
import {trialAccountOwners} from '../schema';

export const controlledFunding=()=>process.env.TRYCOVE_CONTROLLED_FUNDING==='1';
const configured=(name:string)=>(process.env[name]??'').split(',').map(value=>value.trim()).filter(Boolean);
const khiePacks=()=>configured('TRYCOVE_FUNDED_KHIE_PACKS').map(entry=>entry.split('|',1)[0]);

export function fundedRoom(packId:string) {
  return controlledFunding() && (
    packId===process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK ||
    packId===process.env.TRYCOVE_FIBER_TRIAL_PACK ||
    khiePacks().includes(packId)
  );
}

export function preparedKhieRooms() {
  return [...khiePacks(),process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK].filter(Boolean);
}

export function fundedEnrollmentCode(packId:string) {
  return packId===process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK
    ? process.env.TRYCOVE_MANAGED_POCKET_PREVIEW_ACCESS : process.env.TRYCOVE_FUNDED_ENROLLMENT_CODE;
}

export async function fundedParticipant() {
  const user=await authenticatedUser();
  return user&&configured('TRYCOVE_FUNDED_USERS').includes(user.id) ? user : null;
}

export function validEnrollmentCode(expected:string|undefined,code:unknown) {
  if(!expected||typeof code!=='string'||code.length>128)return false;
  const a=Buffer.from(expected),b=Buffer.from(code.trim());
  return a.length===b.length&&timingSafeEqual(a,b);
}

export async function trialAccountAccess(sessionId:string, requireBinding=false) {
  if(!controlledFunding())return true;
  const [owner]=await db.select().from(trialAccountOwners).where(eq(trialAccountOwners.sessionId,sessionId));
  if(!owner)return !requireBinding;
  return (await authenticatedUser())?.id===owner.userId;
}
