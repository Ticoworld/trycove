import {readPrivateTrial} from '@/lib/trials/private-trial-access';
import {createHmac} from 'node:crypto';
import {scenarioPreviewAccess} from '@/lib/trials/scenario-preview-access';

export async function ckbWorkbenchAccess(packId: string, sessionId: string) {
  if (packId!==process.env.TRYCOVE_CKB_WORKBENCH_PACK || !/^[A-Za-z0-9_-]{16,40}$/.test(sessionId)) return null;
  const access=await scenarioPreviewAccess();
  if (!access) return null;
  const ownership=await readPrivateTrial(packId,sessionId);
  if (!ownership) return null;
  const {trial,token}=ownership;
  const owner=createHmac('sha256',access.config.secret)
    .update(JSON.stringify(['ckb-workbench/v1',access.cookie,packId,sessionId,token])).digest('hex');
  return {...access.config,owner,completed:!!trial.session.completedAt};
}
