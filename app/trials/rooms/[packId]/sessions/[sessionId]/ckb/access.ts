import {createHmac} from 'node:crypto';
import {cookies} from 'next/headers';
import {guidedTrialStore} from '@/lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '@/lib/trials/room-auth';
import {scenarioPreviewAccess} from '@/lib/trials/scenario-preview-access';

export async function ckbWorkbenchAccess(packId: string, sessionId: string) {
  if (packId!==process.env.TRYCOVE_CKB_WORKBENCH_PACK || !/^[A-Za-z0-9_-]{16,40}$/.test(sessionId)) return null;
  const access=await scenarioPreviewAccess();
  const token=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  if (!access || !token) return null;
  const trial=await guidedTrialStore.loadSession(sessionId,token);
  if (trial?.session.packId!==packId) return null;
  const owner=createHmac('sha256',access.config.secret)
    .update(JSON.stringify(['ckb-workbench/v1',access.cookie,packId,sessionId,token])).digest('hex');
  return {...access.config,owner,completed:!!trial.session.completedAt};
}
