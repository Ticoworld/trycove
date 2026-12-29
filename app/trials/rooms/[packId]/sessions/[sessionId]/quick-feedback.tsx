'use client';

import {useRef,useState} from 'react';
import type {GuidedTrialStatus} from '../../../../../../lib/trials/room-definitions';
import {reloadToSent,reveal,revealed} from '../../../../reveal';
import {sendTrialFeedback} from './actions';
import styles from './khie-session.module.css';

const answers:[GuidedTrialStatus,string][]=[['completed','It worked'],['failed','Something failed'],['stuck','I got stuck']];

/** Sends one answer about the step on screen to the app's owner. After the campaign it also closes the trial record. */
export function QuickFeedback({appName,packId,sessionId,taskId,note,onNote,finish=false}:{note:string;onNote:(note:string)=>void;appName:string;packId:string;sessionId:string;taskId:string;finish?:boolean}) {
  const send=useRef<HTMLButtonElement>(null);
  const [status,setStatus]=useState<GuidedTrialStatus>();
  const [state,setState]=useState<'idle'|'busy'|'sent'|'failed'>('idle');
  if(state==='sent')return <p ref={revealed} role="status">Sent to {appName}. Thank you.</p>;
  return <form className="stack" onSubmit={async event=>{
    // Not a form action: React would hold “Sending…” back until the save had finished.
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    setState('busy');
    try{
      await sendTrialFeedback(data);
      if(finish){reloadToSent();return;}
      onNote('');
      setState('sent');
    }catch{setState('failed');}
  }}>
    {Object.entries({packId,sessionId,taskId,status:status??'',finish:finish?'1':''}).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
    <div className={styles.answers} role="group" aria-label="How did it go?">{answers.map(([value,label])=>
      <button key={value} type="button" className="button secondary" aria-pressed={status===value} disabled={state==='busy'} onClick={()=>{setStatus(value);reveal(send.current);}}>{label}</button>)}</div>
    <label>Add a note if you like <textarea name="note" value={note} onChange={event=>onNote(event.target.value)} rows={2} maxLength={1200} readOnly={state==='busy'} placeholder="You can send without one. Leave out keys and codes."/></label>
    <p>{appName}’s team and Trycove will read this. Your name isn’t included.</p>
    <button ref={send} className={status?'button':'button secondary'} data-busy={state==='busy'||undefined} disabled={!status||state==='busy'}>{state==='busy'?'Sending…':status?`Send to ${appName}`:'Pick an answer to send'}</button>
    {state==='failed'&&<p ref={revealed} role="alert">That didn’t send. Please try again.</p>}
  </form>;
}
