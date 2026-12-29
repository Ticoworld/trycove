'use client';
import React, {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {AnimatePresence,motion,useReducedMotion} from 'motion/react';
import {CheckCircle2, ExternalLink, MessageSquare, OctagonX, PauseCircle, SkipForward} from 'lucide-react';
import {LeadLine} from '../../../../../components/lead-line';
import type {GuidedTrialDefinition,GuidedTrialStatus} from '../../../../../../lib/trials/room-definitions';
import {reloadToSent,reveal,revealed} from '../../../../reveal';
import {saveGuidedTrialStep,sendTrialFeedback} from './actions';
import styles from './studio.module.css';

type Answer={status:GuidedTrialStatus;note:string;failureEvidence:string};
type Props={resource?:React.ReactNode;packId:string;sessionId:string;definition:GuidedTrialDefinition;initialAnswers:Record<string,Answer|null>;finished:boolean;receiptIntact:boolean;receipts:{version:number;sha256:string;createdAt:string;receipt:string}[]};
type PictureWindow=Window & {documentPictureInPicture?:{requestWindow(options:{width:number;height:number}):Promise<Window>}};
const outcomes: {value:GuidedTrialStatus;label:string;icon:typeof CheckCircle2}[]=[{value:'completed',label:'It worked',icon:CheckCircle2},{value:'failed',label:'Something failed',icon:OctagonX},{value:'stuck',label:'I got stuck',icon:PauseCircle},{value:'skipped',label:"Couldn't try",icon:SkipForward}];
export function TrialReceipts({intact,receipts}:{intact:boolean;receipts:Props['receipts']}){
 return <details><summary>Receipts</summary><p>{intact?'Latest receipt SHA-256 verified.':'Warning: latest receipt digest does not match.'} Results are self-reported and human participation is not independently verified.</p>{receipts.map(r=><details key={r.version}><summary>Receipt v{r.version}, {r.createdAt}</summary><p>SHA-256: <code>{r.sha256}</code></p><pre>{r.receipt}</pre></details>)}</details>;
}
export function TrialStudio({resource,packId,sessionId,definition,initialAnswers,finished,receiptIntact,receipts}:Props){
 const [answers,setAnswers]=useState(initialAnswers); const answerRef=useRef(initialAnswers); const durable=useRef(initialAnswers); const queue=useRef<Promise<void>>(Promise.resolve()); const timers=useRef<Record<string,ReturnType<typeof setTimeout>>>({}); const scheduled=useRef<Record<string,string>>({}); const versions=useRef<Record<string,number>>({});
 const [saving,setSaving]=useState<Record<string,boolean>>({}); const [errors,setErrors]=useState<Record<string,string>>({}); const [index,setIndex]=useState(()=>{const first=definition.tasks.findIndex(t=>!initialAnswers[t.id]);return first<0?definition.tasks.length:first}); const [direction,setDirection]=useState(1); const [pip,setPip]=useState<Window|null>(null); const [supported,setSupported]=useState(false); const [notesOpen,setNotesOpen]=useState(false); const [helpOpen,setHelpOpen]=useState(false); const [finishing,setFinishing]=useState(false); const [ready,setReady]=useState(false); const reducedPreference=useReducedMotion(); const reduced=ready&&reducedPreference;
 useEffect(()=>{setReady(true);setSupported(!!(window as PictureWindow).documentPictureInPicture);return()=>{Object.values(timers.current).forEach(clearTimeout)}},[]);
 const layout=useRef<HTMLDivElement>(null);const notesBox=useRef<HTMLDivElement>(null);const shownIndex=useRef(index);
 // Next and Back sit at the bottom, and the new step starts at the top.
 useEffect(()=>{if(shownIndex.current===index)return;shownIndex.current=index;reveal(layout.current,'start')},[index]);
 const update=(id:string,a:Answer)=>{answerRef.current={...answerRef.current,[id]:a};setAnswers(answerRef.current)};
 const save=useCallback((id:string)=>{clearTimeout(timers.current[id]);const desired=answerRef.current[id];if(!desired)return;const value={...desired,note:desired.note.trim(),failureEvidence:desired.failureEvidence.trim()};const key=JSON.stringify(value);const saved=durable.current[id];if(scheduled.current[id]===key)return;if(!scheduled.current[id] && saved?.status===value.status && saved.note===value.note&&saved.failureEvidence===value.failureEvidence){setSaving(s=>({...s,[id]:false}));setErrors(s=>({...s,[id]:''}));return}scheduled.current[id]=key;const version=(versions.current[id]??0)+1;versions.current[id]=version;setSaving(s=>({...s,[id]:true}));setErrors(s=>({...s,[id]:''}));queue.current=queue.current.catch(()=>{}).then(async()=>{const form=new FormData();form.set('packId',packId);form.set('sessionId',sessionId);form.set('taskId',id);form.set('status',value.status);form.set('note',value.note);form.set('failureEvidence',value.failureEvidence);try{await saveGuidedTrialStep(form);durable.current={...durable.current,[id]:value};if(versions.current[id]===version){delete scheduled.current[id];const current=answerRef.current[id];if(current?.status===value.status && current.note.trim()===value.note&&current.failureEvidence.trim()===value.failureEvidence){setSaving(s=>({...s,[id]:false}));setErrors(s=>({...s,[id]:''}))}}}catch{if(versions.current[id]===version){delete scheduled.current[id];setSaving(s=>({...s,[id]:false}));setErrors(s=>({...s,[id]:'Could not save. Your answer is still here; retry when ready.'}))}}});},[packId,sessionId]);
 // Only a tap moves the page. A step that opens with a note already in it stays at its heading.
 const showNotes=()=>requestAnimationFrame(()=>reveal(notesBox.current));
 function select(id:string,status:GuidedTrialStatus){update(id,{status,note:answerRef.current[id]?.note??'',failureEvidence:status==='failed'||status==='stuck'?answerRef.current[id]?.failureEvidence??'':''});save(id);showNotes()}
 function note(id:string,field:'note'|'failureEvidence',value:string){const old=answerRef.current[id];if(!old)return;update(id,{...old,[field]:value});clearTimeout(timers.current[id]);setSaving(s=>({...s,[id]:true}));timers.current[id]=setTimeout(()=>{const current=answerRef.current[id];const previous=durable.current[id];if(!scheduled.current[id] && current?.status===previous?.status && current?.note.trim()===previous?.note&&current?.failureEvidence.trim()===previous?.failureEvidence){setSaving(s=>({...s,[id]:false}));return}save(id)},700)}
 function move(next:number){if(index<definition.tasks.length){const id=definition.tasks[index].id;save(id)}setDirection(next>index?1:-1);setIndex(next);setNotesOpen(false);setHelpOpen(false)}
 async function openCompanion(){try{const api=(window as PictureWindow).documentPictureInPicture;if(!api)return;const win=await api.requestWindow({width:380,height:560});for(const node of Array.from(document.querySelectorAll('link[rel="stylesheet"],style')))win.document.head.appendChild(node.cloneNode(true));for(const sheet of Array.from(document.styleSheets)){try{const style=win.document.createElement('style');style.textContent=Array.from(sheet.cssRules).map(rule=>rule.cssText).join('\n');win.document.head.appendChild(style)}catch{/* Cross-origin sheets cannot be read; linked styles remain. */}}win.document.title='Trycove companion';win.document.body.className='studio-pip-body';win.addEventListener('pagehide',()=>setPip(null),{once:true});setPip(win)}catch{setErrors(s=>({...s,companion:'Could not open the companion. Continue in this tab.'}))}}
 const task=definition.tasks[index];const current=task?answers[task.id]:null;const busy=task?!!saving[task.id]:false;const dirty=task&&current?current.status!==durable.current[task.id]?.status||current.note.trim()!==durable.current[task.id]?.note||current.failureEvidence.trim()!==durable.current[task.id]?.failureEvidence:false;const attempted=Object.values(answers).filter(a=>a&&a.status!=='skipped').length;const completed=Object.values(answers).filter(a=>a?.status==='completed').length;const allSaved=!Object.values(saving).some(Boolean)&&!definition.tasks.some(t=>!!errors[t.id])&&definition.tasks.every(t=>{const a=answers[t.id],d=durable.current[t.id];return !a || (a.status===d?.status&&a.note.trim()===d.note&&a.failureEvidence.trim()===d.failureEvidence)});
 const problem=current?.status==='failed'||current?.status==='stuck'||current?.status==='skipped';
 const noteShown=!!current&&(problem||notesOpen||!!current.note);
 const blocked=!current||busy||!!dirty||(!!task&&!!errors[task.id]);

 const controls=task&&<div className={styles.answer}>
  <div className={styles.outcomes} role="group" aria-label="Task outcome">
   {outcomes.map(({value,label,icon:Icon})=><button type="button" key={value} aria-pressed={current?.status===value} onClick={()=>select(task.id,value)}><Icon size={21} aria-hidden="true"/>{label}</button>)}
  </div>
  {current&&!noteShown&&<button type="button" className="quiet" onClick={()=>{setNotesOpen(true);showNotes()}}><MessageSquare size={15} aria-hidden="true"/>Add a note</button>}
  {noteShown&&current&&<div ref={notesBox} className={styles.notes}>
   <label htmlFor={`note-${task.id}`}>{current.status==='skipped'?'What got in the way?':'What happened?'} <small>Optional</small></label>
   <textarea id={`note-${task.id}`} value={current.note} maxLength={1200} placeholder="A few words is plenty." onChange={e=>note(task.id,'note',e.target.value)} onBlur={()=>save(task.id)}/>
   {(current.status==='failed'||current.status==='stuck')&&<label>Any error you saw <small>Optional</small><textarea value={current.failureEvidence} maxLength={1200} placeholder="Paste the message, or what would help someone see it too." onChange={e=>note(task.id,'failureEvidence',e.target.value)} onBlur={()=>save(task.id)}/></label>}
   <small>Leave out addresses, keys and passkey details.</small>
  </div>}
  <div className={styles.saved} aria-live="polite">{busy?'Saving…':errors[task.id]?<span role="alert">{errors[task.id]} <button type="button" className="quiet" onClick={()=>save(task.id)}>Try again</button></span>:current&&!dirty?'Saved':null}</div>
 </div>;

 const companion=task&&!finished&&<div className={styles.companion}>
  <p>Step {index+1} of {definition.tasks.length}</p>
  <h2>{task.title}</h2><p>{task.instructions}</p>
  {controls}
  <div className={styles.move}><button type="button" className="button secondary" disabled={index===0} onClick={()=>move(index-1)}>Back</button><button type="button" className="button" disabled={blocked} onClick={()=>move(index+1)}>Next</button></div>
  <button type="button" className="quiet" onClick={()=>{window.focus();pip?.close()}}>Back to Trycove</button>
 </div>;

 const review=finished||!task;
 return <div className={styles.dive} data-focus-mode style={{'--depth':review?1:index/Math.max(1,definition.tasks.length)} as React.CSSProperties}>
  <div className={styles.bar}><strong>{definition.product.name}</strong><span>{definition.application.network}</span><a className="quiet" href={`/trials/rooms/${encodeURIComponent(packId)}`}>Leave</a></div>
  <div ref={layout} className={styles.layout}>
   <LeadLine className={styles.progress} label="Trial progress" at={review?definition.tasks.length:index} marks={definition.tasks.map(item=>({id:item.id,label:item.title}))}/>
   {review?<motion.section className={styles.review} initial={reduced?false:{opacity:0,y:12}} animate={{opacity:1,y:0}}>
    <h1>{finished?'You went all the way down.':'Is this right?'}</h1>
    <p>{finished?'Thank you. ':''}You tried {attempted} of {definition.tasks.length} {definition.tasks.length===1?'step':'steps'}, and {completed} worked.</p>
    <ol className={styles.log}>{definition.tasks.map(item=>{const a=answers[item.id];return <li key={item.id} data-status={a?.status}>
     <h3>{item.title}</h3><strong>{outcomes.find(o=>o.value===a?.status)?.label??'Not recorded'}</strong>
     {a?.note&&<p>{a.note}</p>}{a?.failureEvidence&&<p>Error seen: {a.failureEvidence}</p>}{item.expected&&<p>Should have happened: {item.expected}</p>}
    </li>})}</ol>
    {!finished&&<>
     <p>{definition.product.name}’s team and Trycove will read these answers. Your name isn’t included.</p>
     <form action={async data=>{setFinishing(true);setErrors(s=>({...s,finish:''}));try{await sendTrialFeedback(data);reloadToSent()}catch{setFinishing(false);setErrors(s=>({...s,finish:'That didn’t send. Please try again.'}))}}}>
      <input type="hidden" name="packId" value={packId}/><input type="hidden" name="sessionId" value={sessionId}/><input type="hidden" name="finish" value="1"/>
      <div className="bar"><button className="button" disabled={!allSaved||finishing}>{finishing?'Sending…':`Send to ${definition.product.name}`}</button><button type="button" className="button secondary" onClick={()=>move(definition.tasks.length-1)}>Change an answer</button></div>
     </form>
     {errors.finish&&<p ref={revealed} role="alert">{errors.finish}</p>}{!allSaved&&<p role="alert">Some answers aren’t saved yet.</p>}
    </>}
    <TrialReceipts intact={receiptIntact} receipts={receipts}/>
   </motion.section>:<AnimatePresence mode="wait" initial={false}><motion.section className={styles.step} key={task.id} initial={reduced?false:{opacity:0,y:direction*34}} animate={{opacity:1,y:0}} exit={reduced?undefined:{opacity:0,y:direction*-34}} transition={{duration:.22}}>
    <div className={styles.task}>
     <p className={styles.count}>Step {index+1} of {definition.tasks.length}</p>
     <h1>{task.title}</h1>
     <p>{task.instructions}</p>
     {task.expected&&<p className={styles.expected}><strong>You should see</strong>{task.expected}</p>}
     <div className={styles.tools}>
      {definition.preparedResource?resource:<a className="button" href={task.launch?.url??definition.application.url} target="_blank" rel="noreferrer">Open {task.launch?.name??definition.application.name}<ExternalLink size={16} aria-hidden="true"/></a>}
      {supported&&<button type="button" className="quiet" onClick={openCompanion} disabled={!!pip}>{pip?'Floating':'Float the steps'}</button>}
      <button type="button" className="quiet" aria-expanded={helpOpen} onClick={()=>setHelpOpen(!helpOpen)}>{helpOpen?'Hide hint':'Hint'}</button>
     </div>
     {errors.companion&&<p role="alert">{errors.companion}</p>}
     {helpOpen&&<div ref={revealed} className={styles.hint}><strong>Look for</strong><ul>{task.observe.map(x=><li key={x}>{x}</li>)}</ul>{definition.application.relatedApps.map(a=><p key={a.url}><a href={a.url} target="_blank" rel="noreferrer">{a.name}</a>: {a.role}</p>)}</div>}
    </div>
    <h2>How did it go?</h2>
    {controls}
    <div className={styles.move}><button type="button" className="button secondary" disabled={index===0} onClick={()=>move(index-1)}>Back</button><button type="button" className="button" disabled={blocked} onClick={()=>move(index+1)}>{index===definition.tasks.length-1?'Check my answers':'Next step'}</button></div>
   </motion.section></AnimatePresence>}
  </div>
  {pip&&companion&&createPortal(companion,pip.document.body)}
 </div>;
}
