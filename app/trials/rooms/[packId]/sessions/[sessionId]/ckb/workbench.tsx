'use client';

import {useEffect,useState} from 'react';
import type {FormEvent} from 'react';
import type {WorkbenchCell,WorkbenchState} from '@/lib/trials/ckb-workbench';
import styles from '@/app/trials/scenarios/scenario.module.css';

const phaseText:Record<WorkbenchState['phase'],string>={
  idle:'Ready to prepare',preparing:'Starting a private CKB chain…',resetting:'Closing the previous chain before reset…',ready:'Devnet ready',
  running:'Waiting for CKB confirmation…',retry:'Checking the saved submission is available',
  review:'The saved submission still needs confirmation',
  committed:'Transaction committed',expired:'Workspace expired',failed:'The private chain could not start',
};

function Cells({cells}:{cells:WorkbenchCell[]}) {
  return <dl className={styles.values}>{cells.map(cell=><div key={cell.txHash+':'+cell.index}>
    <dt>{cell.status} · {cell.shannons} shannons</dt>
    <dd><code>{cell.txHash}:{cell.index}</code></dd>
    <dd>Lock address <code>{cell.lock}</code></dd>
    <dd>Data <code>{cell.data}</code></dd>
  </div>)}</dl>;
}

export function CkbWorkbench({endpoint,completed}:{endpoint:string;completed:boolean}) {
  const [state,setState]=useState<WorkbenchState|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const phase=state?.phase;
  useEffect(()=>{
    if (busy||phase==='committed'||phase==='failed'||phase==='expired') return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      try {
        const response=await fetch(endpoint,{signal:controller.signal,cache:'no-store'});
        if (!response.ok) throw new Error('Could not load the private workspace.');
        const data=await response.json();
        if (!controller.signal.aborted) setState(data);
      } catch {
        if (!controller.signal.aborted) setError('Could not refresh the workspace.');
      } finally {
        if (!controller.signal.aborted) timer=setTimeout(refresh,phase==='ready'?5000:1200);
      }
    };
    void refresh();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[endpoint,busy,phase]);

  async function act(action:string,parameters:Record<string,string>={}) {
    setBusy(true);setError('');
    try {
      const response=await fetch(endpoint+'?'+new URLSearchParams({action,...parameters}),{method:'POST'});
      const data=await response.json();
      if (!response.ok) throw new Error(data.error);
      setState(data);
    } catch (cause) {
      setError(cause instanceof Error?cause.message:'Could not update the workspace.');
    } finally {setBusy(false);}
  }
  function build(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    void act('draft',{amount:String(fields.get('amount')),destination:String(fields.get('destination'))});
  }

  return <div className={styles.workspace}>
    <section className={styles.panel}>
      <h2 aria-live="polite">{phase?phaseText[phase]:'Checking workspace…'}</h2>
      {error&&<p role="alert">{error}</p>}
      {phase==='idle'&&!completed&&<button className="button" disabled={busy} onClick={()=>void act('prepare')}>Prepare identities</button>}
      {(phase==='expired'||phase==='failed')&&!completed&&<button className="button secondary" disabled={busy} onClick={()=>void act('reset')}>Reset private environment</button>}
      {state?.genesis&&<dl className={styles.values}>
        <div><dt>Private genesis</dt><dd><code>{state.genesis}</code></dd></div>
        <div><dt>Funded identity</dt><dd><code>{state.source}</code></dd></div>
        <div><dt>Receiving identity</dt><dd><code>{state.receiver}</code></dd></div>
      </dl>}
    </section>
    {state?.cells&&<section className={styles.panel}><h2>Observed cells</h2><Cells cells={state.cells}/></section>}
    {phase==='ready'&&!completed&&<section className={styles.panel}>
      <h2>Build a transaction</h2>
      <form className="stack" onSubmit={build}>
        <label>Amount in CKB <input name="amount" inputMode="decimal" defaultValue="61" required maxLength={12}/></label>
        <label>Destination <select name="destination"><option value="receiver">Receiving identity</option><option value="self">Funded identity</option></select></label>
        <button className="button secondary" disabled={busy}>Review transaction</button>
      </form>
    </section>}
    {state?.draft&&!state.result&&<section className={styles.panel}>
      <h2>Review outputs</h2>
      <p>Fee {state.draft.fee} shannons</p>
      <Cells cells={state.draft.outputs}/>
      {!completed&&(phase==='ready'||phase==='retry'||phase==='review')&&<button className="button" disabled={busy}
        onClick={()=>void act('execute',{hash:state.draft!.hash})}>{phase==='ready'?'Execute on devnet':'Reconcile submission'}</button>}
    </section>}
    {state?.result&&<section className={styles.panel}>
      <h2>Scenario receipt</h2>
      <dl className={styles.values}>
        <div><dt>Committed transaction</dt><dd><code>{state.result.hash}</code></dd></div>
        <div><dt>Canonical block</dt><dd><code>{state.result.block}</code></dd></div>
        <div><dt>Receipt SHA-256</dt><dd><code>{state.result.sha256}</code></dd></div>
      </dl>
      <a className="button secondary" href={endpoint+'?action=receipt'}>Download scenario receipt</a>
      {!completed&&<button className="button secondary" disabled={busy} onClick={()=>void act('reset')}>Reset private environment</button>}
    </section>}
    {phase&&phase!=='idle'&&<a href={endpoint+'?action=history'}>Download receipt history</a>}
  </div>;
}
