'use client';

import {useState} from 'react';
import type {GuidedTrialStatus} from '../../../../../../lib/trials/room-definitions';
import {finishGuidedTrial,saveGuidedTrialStep} from './actions';
import styles from './khie-session.module.css';

const answers:[GuidedTrialStatus,string][]=[['completed','It worked'],['failed','Something failed'],['stuck','I got stuck']];

/** One optional note about the step on screen. Sending it after the campaign also closes the trial record. */
export function QuickFeedback({packId,sessionId,taskId,finish}:{packId:string;sessionId:string;taskId:string;finish:boolean}) {
  const [status,setStatus]=useState<GuidedTrialStatus>();
  const [state,setState]=useState<'idle'|'busy'|'sent'|'failed'>('idle');
  if(state==='sent')return <p role="status">Thank you. It’s saved with your session.</p>;
  return <form className="stack" onSubmit={async event=>{
    // Not a form action: React would hold “Sending…” back until the save had finished.
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    setState('busy');
    try{
      await saveGuidedTrialStep(data);
      if(finish){await finishGuidedTrial(data);window.location.reload();return;}
      setState('sent');
    }catch{setState('failed');}
  }}>
    {Object.entries({packId,sessionId,taskId,status:status??''}).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
    <div className={styles.answers} role="group" aria-label="How did it go?">{answers.map(([value,label])=>
      <button key={value} type="button" className="button secondary" aria-pressed={status===value} disabled={state==='busy'} onClick={()=>setStatus(value)}>{label}</button>)}</div>
    <label>Add a note if you like <textarea name="note" rows={2} maxLength={1200} readOnly={state==='busy'} placeholder="You can send without one. Leave out keys and codes."/></label>
    <button className={status?'button':'button secondary'} data-busy={state==='busy'||undefined} disabled={!status||state==='busy'}>{state==='busy'?'Sending…':status?'Send feedback':'Pick an answer to send'}</button>
    {state==='failed'&&<p role="alert">That didn’t save. Please try again.</p>}
  </form>;
}
