import {cookies} from 'next/headers';
import {notFound} from 'next/navigation';
import {FiberPlayground} from '@/app/fiber/fiber-playground';
import {authenticatedUser} from '@/lib/authorization';
import {guidedTrialStore} from '@/lib/trials/guided-room-store';
import {payoutWindowMs,pudgeFundingEnabled} from '@/lib/trials/pudge-funding';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '@/lib/trials/room-auth';
import {fiberFundingChallenge,readFiberAllocation} from '@/lib/trials/fiber-allocation';
import {db} from '@/lib/db';
import {pudgePools} from '@/lib/schema';
import {and,eq} from 'drizzle-orm';
import {confirmFiberReturn,requestFiberAllocation} from './actions';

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
  const [pool] = user ? await db.select().from(pudgePools).where(and(eq(pudgePools.packId,packId),
    eq(pudgePools.packVersion,Number(trial.session.definitionVersion)))) : [];
  const allocation = pool && user ? await readFiberAllocation(sessionId,user.id) : undefined;
  const managed = pool && {
    expiresAt: trial.session.completedAt || pool.closedAt || pool.hostedRevokedAt ? 0 : Math.min(
      new Date(trial.session.startedAt).getTime()+payoutWindowMs,pool.hostedExpiresAt?.getTime() ?? Infinity),
    amountCkb:pool.allocationCkb, challenge:fiberFundingChallenge(sessionId), allocation,
    request:requestFiberAllocation.bind(null,packId,sessionId), confirmReturn:confirmFiberReturn.bind(null,packId,sessionId),
  };
  return <main className="page-shell stack">
    <a href={`/trials/rooms/${encodeURIComponent(packId)}/sessions/${encodeURIComponent(sessionId)}`}>Back to Trial Room</a>
    {fundingEnabled && !user ? <p><a href="/account" target="_blank" rel="noreferrer">Sign in</a> and reload to use the funding pool.</p> :
      !managed ? <p role="status">Prepared funding is unavailable for this Trial Room.</p> : null}
    <FiberPlayground sessionId={sessionId} managed={managed} />
  </main>;
}
