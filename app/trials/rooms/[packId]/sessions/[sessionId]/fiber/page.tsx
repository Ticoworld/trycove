import {cookies} from 'next/headers';
import {notFound} from 'next/navigation';
import {FiberPlayground} from '@/app/fiber/fiber-playground';
import {authenticatedUser} from '@/lib/authorization';
import {guidedTrialStore} from '@/lib/trials/guided-room-store';
import {pudgeFundingEnabled} from '@/lib/trials/pudge-funding';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '@/lib/trials/room-auth';
import {PudgeRequest} from '../pudge-request';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const metadata = {robots: {index: false, follow: false}, referrer: 'no-referrer'};

export default async function FiberTrialPage({params}: {params: Promise<{packId: string; sessionId: string}>}) {
  const {packId, sessionId} = await params;
  if (packId !== process.env.TRYCOVE_FIBER_TRIAL_PACK || !/^[A-Za-z0-9_-]{16,40}$/.test(sessionId)) notFound();

  const token = (await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
  if (!token) notFound();
  const trial = await guidedTrialStore.loadSession(sessionId, token);
  if (!trial || trial.session.packId !== packId || !trial.latestReceipt) notFound();

  const fundingEnabled = pudgeFundingEnabled();
  const user = fundingEnabled ? await authenticatedUser() : null;
  return <main className="page-shell stack">
    <a href={`/trials/rooms/${encodeURIComponent(packId)}/sessions/${encodeURIComponent(sessionId)}`}>Back to Trial Room</a>
    <FiberPlayground sessionId={sessionId} />
    <div id="fiber-room-funding">
      {fundingEnabled ? <PudgeRequest packId={packId} sessionId={sessionId}
        version={Number(trial.session.definitionVersion)} userId={user?.id}
        preparation={trial.definition.readiness?.pudgePreparation} finished={!!trial.session.completedAt} showUnavailable />
        : <p role="status">Prepared funding is unavailable for this Trial Room.</p>}
    </div>
  </main>;
}
