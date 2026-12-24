'use server';

import {cookies} from 'next/headers';
import {checkApplicationAvailability} from '../../../../../../lib/trials/application-probe';
import {guidedTrialStore} from '../../../../../../lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../../../../../lib/trials/room-auth';
import {trialAccountAccess} from '../../../../../../lib/trials/funded-admission';

export async function checkSessionAvailability(packId:string,sessionId:string,_:string,_form:FormData) {
  const token=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  const session=token && await trialAccountAccess(sessionId) ? await guidedTrialStore.loadSession(sessionId,token) : null;
  if (!session || session.session.packId!==packId) return 'Open your private trial session to check availability.';
  try {
    const status=await checkApplicationAvailability(session.definition.application.url);
    if(status>=200&&status<300) return `Application endpoint responded successfully (HTTP ${status}).`;
    if(status>=300&&status<400) return `Endpoint returned a redirect (HTTP ${status}). Open the app to check its destination.`;
    return `Endpoint returned HTTP ${status}. Open the app to check its sign-in or browser requirements.`;
  } catch {
    return 'Live availability could not be verified. Open the application to check it in your browser.';
  }
}
