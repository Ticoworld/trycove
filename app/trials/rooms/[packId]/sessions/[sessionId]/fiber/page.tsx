import {readPrivateTrial} from '@/lib/trials/private-trial-access';
import {notFound} from 'next/navigation';
import {FiberPlayground} from '@/app/fiber/fiber-playground';
import {authenticatedUser} from '@/lib/authorization';
import {payoutWindowMs,pudgeFundingEnabled} from '@/lib/trials/pudge-funding';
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

  const trial = (await readPrivateTrial(packId,sessionId))?.trial;
  if (!trial?.latestReceipt) notFound();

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
