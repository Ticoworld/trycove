'use client';

import {useActionState} from 'react';
import {checkSessionTransaction} from './transaction-check-action';

export function TransactionCheck({packId,sessionId}:{packId:string;sessionId:string}) {
  const [result,action,pending]=useActionState(checkSessionTransaction.bind(null,packId,sessionId),null);
  return <details className="card">
    <summary>Check a Pudge transaction</summary>
    <form action={action} className="stack">
      <label>Transaction hash <input name="hash" required minLength={66} maxLength={66} pattern="0x[0-9a-fA-F]{64}"/></label>
      <button disabled={pending}>{pending?'Checking…':'Check transaction'}</button>
    </form>
    {result&&<p role="status">{result.message}{result.hash&&<> <a href={'https://pudge.explorer.nervos.org/transaction/'+result.hash} target="_blank" rel="noreferrer">View on Pudge Explorer</a></>}</p>}
  </details>;
}
