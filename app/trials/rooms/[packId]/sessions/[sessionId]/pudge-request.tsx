import Link from 'next/link';
import {and,eq} from 'drizzle-orm';
import {db} from '../../../../../../lib/db';
import {pudgeAllocations,pudgePools} from '../../../../../../lib/schema';
import {ActionForm} from '../../../../../account/action-form';
import {requestPudge} from '../../../../../builder/pudge-actions';
import {PudgeRefresh} from './pudge-refresh';

export async function PudgeRequest({packId,sessionId,version,userId,finished}:{
  packId:string;sessionId:string;version:number;userId?:string;finished:boolean;
}) {
  const [pool]=await db.select().from(pudgePools).where(and(eq(pudgePools.packId,packId),eq(pudgePools.packVersion,version)));
  if (!pool) return null;
  const [allocation]=userId?await db.select().from(pudgeAllocations).where(and(eq(pudgeAllocations.sessionId,sessionId),eq(pudgeAllocations.testerId,userId))):[];
  return <section className="card stack">
    <h2>Pudge testnet funding</h2>
    {allocation?<><p role="status">{allocation.amountCkb} CKB · {allocation.state==='paid'
      ? <Link href={'https://pudge.explorer.nervos.org/transaction/'+allocation.payoutTx}>View confirmed payout</Link>
      : allocation.state==='reserved'?(allocation.signedPayout?'Automatic payout is being processed.':'Reserved. Awaiting payout.'):'Cancelled'}</p>
      {allocation.state==='reserved'&&<PudgeRefresh/>}</>
      : finished||pool.closedAt?<p>Funding requests are closed for this session.</p>
      : !userId?<p><Link href="/account" target="_blank">Sign in in a new tab</Link> and reload this session to request funds.</p>
      : <ActionForm className="stack" action={requestPudge.bind(null,packId,sessionId)}>
        <p>Request {pool.allocationCkb} testnet CKB using your Pudge wallet address. The application may require additional testnet CKB for fees or cell capacity.</p>
        <label>Pudge receiving address <input name="address" placeholder="ckt1…" required maxLength={254}/></label>
        <button>Request testnet CKB</button>
      </ActionForm>}
  </section>;
}
