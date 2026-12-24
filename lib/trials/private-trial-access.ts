import {cookies} from 'next/headers';
import {guidedTrialStore} from './guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE} from './room-auth';
import {trialAccountAccess} from './funded-admission';

export async function readPrivateTrial(packId:string, sessionId:string) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(sessionId)) return null;
  const token=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  if (!token) return null;
  const trial=await guidedTrialStore.loadSession(sessionId,token);
  return trial?.session.packId===packId&&await trialAccountAccess(sessionId) ? {token,trial} : null;
}
