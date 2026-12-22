import Link from 'next/link';
import {fixedPointToString} from '@ckb-ccc/core';
import {inArray} from 'drizzle-orm';
import {db} from '../../lib/db';
import {pudgeAllocations,pudgePools} from '../../lib/schema';
import {pudgeBalance,SHANNONS} from '../../lib/trials/pudge-chain';
import {ActionForm} from '../account/action-form';
import {configurePool,configureHostedPool,managePool} from './pudge-actions';
import {hostedPudgeSlot,pudgeChangeReserve} from '../../lib/trials/pudge-funding';

export async function PudgePools({projectId,rooms}:{projectId:string;rooms:{id:string;version:number|null;label:string}[]}) {
  if (!rooms.length) return null;
  const pools=await db.select().from(pudgePools).where(inArray(pudgePools.packId,rooms.map(room=>room.id)));
  const allocations=pools.length?await db.select().from(pudgeAllocations).where(inArray(pudgeAllocations.poolId,pools.map(pool=>pool.id))):[];
  const eligible=rooms.filter(room=>room.version&&!pools.some(pool=>pool.packId===room.id&&pool.packVersion===room.version));
  const slot=hostedPudgeSlot(projectId);
  return <section className="card stack">
    <h2>Pudge funding</h2>
    <p>Create a pool for a published trial version using a dedicated Pudge wallet. Testers can reserve funds as soon as the pool has enough indexed CKB.</p>
    <p>Sign manual payouts in your wallet and verify each transaction here. Hosted payouts are available when an operator has prepared a dedicated signer for your product.</p>
    {slot&&!pools.some(pool=>pool.id===slot.poolId)&&<details><summary>Hosted enrollment available</summary>
      <p>Dedicated address <code style={{overflowWrap:'anywhere'}}>{slot.address}</code></p>
      <p>Recovery address <code style={{overflowWrap:'anywhere'}}>{slot.recoveryAddress}</code></p>
      <p>Signing window ends {new Date(slot.expiresAt).toISOString()}. Fund the chosen budget and any listed change reserve. Allow up to 1 extra CKB for fees.</p>
      {eligible.map(room=><ActionForm key={room.id} className="stack" action={configureHostedPool.bind(null,projectId)}>
        <input type="hidden" name="packId" value={room.id}/><input type="hidden" name="version" value={room.version??''}/>
        <h3>{room.label}</h3>
        {pudgeChangeReserve(room.id)>0&&<p>Keep 61 CKB of change capacity in the pool in addition to the payout budget.</p>}
        <label>Total budget (CKB) <input type="number" name="budget" min={61} max={slot.maxBudgetCkb} defaultValue={slot.maxBudgetCkb} required/></label>
        <label>Per tester (CKB) <input type="number" name="allocation" min={61} max={slot.maxAllocationCkb} defaultValue={slot.maxAllocationCkb} required/></label>
        <label><input type="checkbox" name="consent" value="yes" required/> Authorize testnet payouts within these limits and the displayed signing window</label>
        <button className="button">Enroll hosted payouts</button>
      </ActionForm>)}
    </details>}
    {eligible.map(room=><details key={room.id}><summary>Set up funding for {room.label}</summary>
      <ActionForm className="stack" action={configurePool.bind(null,projectId)}>
        <input type="hidden" name="packId" value={room.id}/><input type="hidden" name="version" value={room.version??''}/>
        <label>Dedicated Pudge pool address <input name="address" required maxLength={254}/></label>
        <label>Pudge recovery address <input name="recoveryAddress" required maxLength={254}/></label>
        <label>Total allocation limit (CKB) <input type="number" name="budget" min={61} max={100000} required/></label>
        <label>Per tester (CKB) <input type="number" name="allocation" min={61} max={100000} required/></label>
        <button className="button">Create pool for manual payouts</button>
      </ActionForm></details>)}
    {pools.map(pool=>{
      const rows=allocations.filter(row=>row.poolId===pool.id);
      const paid=rows.filter(row=>row.state==='paid').reduce((sum,row)=>sum+row.amountCkb,0);
      const reserved=rows.filter(row=>row.state==='reserved').reduce((sum,row)=>sum+row.amountCkb,0);
      const returned=rows.reduce((sum,row)=>sum+BigInt(row.returnedShannons ?? '0'),0n);
      const action=managePool.bind(null,projectId,pool.id);
      return <details key={pool.id} className="card"><summary>{pool.packId} v{pool.packVersion} · {pool.recoveryTx?'Recovered':pool.closedAt?'Closed':'Open'}</summary>
        <p>{paid} paid · {reserved} reserved · {pool.budgetCkb} CKB limit</p>
        {pool.changeReserveCkb>0&&<p>{pool.changeReserveCkb} CKB change reserve · {fixedPointToString(returned)} CKB returned. Returns replenish the pool balance. The payout limit counts total allocations.</p>}
        <p>Pool ID <code style={{overflowWrap:'anywhere'}}>{pool.id}</code></p>
        <p>{pool.hostedRevokedAt?'Hosted signing revoked':pool.hostedExpiresAt?`Hosted signing window ends ${pool.hostedExpiresAt.toISOString()}`:'Manual payouts'}</p>
        {pool.hostedExpiresAt&&!pool.hostedRevokedAt&&!pool.closedAt&&<ActionForm action={action}>
          <input type="hidden" name="operation" value="revoke"/>
          <p>Revocation stops new requests and signing. A signed payout may need reconciliation.</p>
          <button className="button">Revoke hosted signing</button>
        </ActionForm>}
        <p>Pool address <code style={{overflowWrap:'anywhere'}}>{pool.address}</code></p>
        <p>Recovery address <code style={{overflowWrap:'anywhere'}}>{pool.recoveryAddress}</code></p>
        {pool.recoveryTx?<p>Confirmed recovery <Link href={explorer+pool.recoveryTx}>View Pudge transaction</Link></p>:<PoolBalance address={pool.address}/>}
        {!pool.closedAt&&rows.map(row=><div className="stack" key={row.sessionId}>
          <p>{row.amountCkb} CKB · {row.state} · <code style={{overflowWrap:'anywhere'}}>{row.address}</code></p>
          {row.payoutTx&&<Link href={explorer+row.payoutTx}>View Pudge payout</Link>}
          {row.returnTx&&<Link href={explorer+row.returnTx}>View verified return of {fixedPointToString(BigInt(row.returnedShannons!))} CKB</Link>}
          {row.state==='reserved'&&row.signedPayout&&<p>Automatic payout pending reconciliation.</p>}
          {row.state==='reserved'&&!row.signedPayout&&<>
            <ActionForm className="stack" action={action}>
              <input type="hidden" name="operation" value="pay"/><input type="hidden" name="sessionId" value={row.sessionId}/>
              <label>Payout transaction hash <input name="transaction" required maxLength={66}/></label>
              <label>Recipient output index <input type="number" name="index" defaultValue={0} min={0} required/></label>
              <button className="button">Verify payout</button>
            </ActionForm>
            <ActionForm action={action}>
              <input type="hidden" name="operation" value="cancel"/><input type="hidden" name="sessionId" value={row.sessionId}/>
              <button className="button">Cancel unpaid reservation</button>
            </ActionForm>
          </>}
        </div>)}
        {!pool.closedAt&&<ActionForm action={action}><input type="hidden" name="operation" value="close"/><button className="button">Close pool to new requests</button></ActionForm>}
        {pool.closedAt&&!pool.recoveryTx&&<ActionForm className="stack" action={action}>
          <input type="hidden" name="operation" value="recover"/>
          <p>After closing, sweep the ordinary CKB cells to the saved recovery address in one wallet transaction.</p>
          <label>Sweep transaction hash <input name="transaction" required maxLength={66}/></label>
          <button className="button">Verify sweep</button>
        </ActionForm>}
      </details>;
    })}
  </section>;
}

const explorer='https://pudge.explorer.nervos.org/transaction/';
async function PoolBalance({address}:{address:string}) {
  const balance=await pudgeBalance(address).catch(()=>null);
  return <p>{balance===null?'Pudge balance unavailable.':`Indexed ordinary CKB balance ${balance/SHANNONS}.${String(balance%SHANNONS).padStart(8,'0')}`}</p>;
}
