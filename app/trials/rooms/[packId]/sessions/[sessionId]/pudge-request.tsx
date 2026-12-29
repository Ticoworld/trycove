import Link from 'next/link';
import {and,eq} from 'drizzle-orm';
import {db} from '../../../../../../lib/db';
import {pudgeAllocations,pudgePools} from '../../../../../../lib/schema';
import {ActionForm} from '../../../../../account/action-form';
import {requestPudge} from '../../../../../builder/pudge-actions';
import {PudgeRefresh} from './pudge-refresh';
import {pudgePreparationTotal,type GuidedTrialDefinition} from '../../../../../../lib/trials/room-definitions';

export async function PudgeRequest({packId,sessionId,version,userId,finished,preparation,showUnavailable}:{
  packId:string;sessionId:string;version:number;userId?:string;finished:boolean;
  preparation?:NonNullable<NonNullable<GuidedTrialDefinition['readiness']>['pudgePreparation']>;
  showUnavailable?:boolean;
}) {
  // Pools belong to numbered versions. A trial labelled “1.0.0” has none, and asking the database for one is an error.
  const [pool]=!Number.isSafeInteger(version)?[]:await db.select().from(pudgePools).where(and(eq(pudgePools.packId,packId),eq(pudgePools.packVersion,version)));
  if (!pool) return showUnavailable ? <p role="status">Prepared funding is unavailable for this Trial Room.</p> : null;
  const [allocation]=userId?await db.select().from(pudgeAllocations).where(and(eq(pudgeAllocations.sessionId,sessionId),eq(pudgeAllocations.testerId,userId))):[];
  return <section className="card stack">
    <h2>Pudge testnet funding</h2>
    {allocation?<><p role="status">{allocation.amountCkb} CKB · {allocation.state==='paid'
      ? <Link href={'https://pudge.explorer.nervos.org/transaction/'+allocation.payoutTx}>View confirmed payout</Link>
      : allocation.state==='reserved'?(allocation.signedPayout?'Automatic payout is being processed.':'Reserved. Awaiting payout.'):'Cancelled'}</p>
      {allocation.state==='reserved'&&<PudgeRefresh/>}</>
      : finished||pool.closedAt||pool.hostedRevokedAt||(pool.hostedExpiresAt&&pool.hostedExpiresAt.getTime()<=Date.now())?<p>Funding requests are closed for this session.</p>
      : !userId?<p><Link href="/account" target="_blank">Sign in in a new tab</Link> and reload this session to request funds.</p>
      : <ActionForm className="stack" action={requestPudge.bind(null,packId,sessionId)}>
        <p>Request {pool.allocationCkb} testnet CKB using your Pudge receiving address. Copy the public address from your wallet on Pudge. Never enter a recovery phrase or private key.</p>
        <p>The application may require additional testnet CKB for fees or cell capacity. Check its preparation guidance before signing.</p>
        {preparation&&<p>Builder estimate for this app · {pudgePreparationTotal(preparation)} CKB total. {pool.allocationCkb<pudgePreparationTotal(preparation)
          ? 'Check your existing balance and obtain the remaining capacity before using the app.' : 'Check your balance and wallet fees before using the app.'}</p>}
        <label>Pudge receiving address <input name="address" placeholder="ckt1…" required maxLength={254}/></label>
        <button className="button">Request testnet CKB</button>
      </ActionForm>}
  </section>;
}
