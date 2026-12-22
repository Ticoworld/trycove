'use client';

import {useActionState} from 'react';
import {checkSessionTransaction} from './transaction-check-action';

export function TransactionCheck({packId,sessionId,prepared=false}:{packId:string;sessionId:string;prepared?:boolean}) {
  const [result,action,pending]=useActionState(checkSessionTransaction.bind(null,packId,sessionId),null);
  return <details className="card">
    <summary>{prepared ? "Verify your prepared payment" : "Check a Pudge transaction"}</summary>
    <form action={action} className="stack">
      {!prepared&&<label>Transaction hash <input name="hash" required minLength={66} maxLength={66} pattern="0x[0-9a-fA-F]{64}"/></label>}
      <button disabled={pending}>{pending?'Checking…':'Check transaction'}</button>
    </form>
    {result&&<p role="status">{result.message}{result.hash&&<> <a href={'https://pudge.explorer.nervos.org/transaction/'+result.hash} target="_blank" rel="noreferrer">View on Pudge Explorer</a></>}</p>}
    {result?.hash&&<p>{result.expectedAction==='matched'?'Expected action verified. The transaction contains the configured ordinary CKB output.'
      :result.expectedAction==='mismatch'?'Expected action mismatch. The configured recipient and amount were absent.'
      :'Expected action was not evaluated. A confirmed transaction and a configured output rule are required.'}</p>}
  </details>;
}
