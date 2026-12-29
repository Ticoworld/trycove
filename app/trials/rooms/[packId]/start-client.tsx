'use client';
import Link from 'next/link';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {startGuidedTrial} from './actions';
import {refusalText} from '../../../../lib/trials/start-refusal';
import styles from './room.module.css';
type SavedSession={id:string;startedAt:string;open?:boolean};
const valid=(x:unknown):x is SavedSession=>!!x&&typeof x==='object'&&typeof (x as SavedSession).id==='string'&&/^[A-Za-z0-9_-]{16,40}$/.test((x as SavedSession).id)&&typeof (x as SavedSession).startedAt==='string';
const sessionUrl=(packId:string,id:string)=>`/trials/rooms/${encodeURIComponent(packId)}/sessions/${id}`;
/** What the server says about a trial this browser started: null means it is gone, undefined means no answer. */
async function check(packId:string,item:SavedSession){
 try{
  const response=await fetch(`${sessionUrl(packId,item.id)}/status`,{cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(response.status===404)return null;
  return response.ok?{...item,open:(await response.json()).state==='open'}:undefined;
 }catch{return undefined;}
}
const readSaved=(packId:string)=>{try{const data:unknown=JSON.parse(localStorage.getItem(`trycove-guided-trials:${packId}`)??'[]');return Array.isArray(data)?data.filter(valid):[];}catch{return [];}};
/** Kept until a start is answered, so trying again after a dropped connection finds the trial that already started. */
function startKey(packId:string){
 const name=`trycove-start-key:${packId}`;
 try{
  const [kept,at]=(localStorage.getItem(name)??'').split('|');
  if(/^[A-Za-z0-9_-]{43}$/.test(kept)&&Date.now()-Number(at)<90*60_000)return kept;
  const key=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace('=','');
  localStorage.setItem(name,`${key}|${Date.now()}`);
  return key;
 }catch{return '';}
}
const subscribeToHydration=()=>()=>{};
export function GuidedTrialStart({packId,enrollmentOpen,applicationName,previewProtected=false,publicEntry=false}:{packId:string;enrollmentOpen:boolean;applicationName?:string;previewProtected?:boolean;publicEntry?:boolean}){
 const hydrated=useSyncExternalStore(subscribeToHydration,()=>true,()=>false);
 const [previewCode,setPreviewCode]=useState('');const guard=useRef(false);const [busy,setBusy]=useState(false);const [saved,setSaved]=useState<SavedSession[]>([]);const [error,setError]=useState('');const [direct,setDirect]=useState('');
 useEffect(()=>{
  let active=true;
  void Promise.all(readSaved(packId).map(item=>check(packId,item))).then(found=>{if(active)setSaved(readSaved(packId).flatMap((item,index)=>found[index]===null?[]:[found[index]??item]));});
  return()=>{active=false};
 },[packId]);
 const open=enrollmentOpen?saved.find(item=>item.open):undefined;
 async function begin(){
  if(guard.current||direct)return;
  guard.current=true;setBusy(true);setError('');
  try{
   // Asked again on every tap: another tab may have started or ended a trial since this page loaded.
   const recent=readSaved(packId).slice(0,3),found=await Promise.all(recent.map(item=>check(packId,item)));
   const held=found.find(item=>item?.open);
   if(held){setDirect(sessionUrl(packId,held.id));window.location.assign(sessionUrl(packId,held.id));return;}
   // Without an answer, starting could take a second place while the first is still theirs.
   if(found.some((item,index)=>item===undefined&&Date.parse(recent[index].startedAt)>Date.now()-90*60_000))throw new Error('No answer');
   const session=await startGuidedTrial(packId,true,previewCode,publicEntry?startKey(packId):'');
   if(!session||'refused' in session){
    guard.current=false;setBusy(false);
    setError(session?refusalText(session.refused):publicEntry?'This trial can’t be started right now.':'Enter the preview access code to start.');
    return;
   }
   const url=sessionUrl(packId,session.sessionId);
   setDirect(url);
   try {
    const key=`trycove-guided-trials:${packId}`;
    const entries=readSaved(packId);
    localStorage.setItem(key,JSON.stringify([{id:session.sessionId,startedAt:session.startedAt},...entries.filter(x=>x.id!==session.sessionId)].slice(0,12)));
    localStorage.removeItem(`trycove-start-key:${packId}`);
   } catch { /* The session still opens if browser storage is disabled. */ }
   window.location.assign(url);
  }catch{guard.current=false;setBusy(false);setError('That didn’t go through. Check your internet and try again.');}
 }
 return <div className={styles.start}>
  {enrollmentOpen&&previewProtected&&<label>Preview access code <input type="password" value={previewCode} onChange={event=>setPreviewCode(event.target.value)} autoComplete="off" maxLength={128}/></label>}
  {enrollmentOpen&&<button type="button" className="button" onClick={begin} disabled={!hydrated||busy||!!direct}>{busy?(open?'Opening…':'Starting…'):open?'Carry on with your trial':publicEntry&&applicationName?`Try ${applicationName}`:'Start'}</button>}
  {direct&&<p role="status">Your session is ready. <a href={direct}>Open your session</a></p>}
  {error&&<p role="alert">{error}</p>}
  {saved.some(item=>item!==open)&&<div className={styles.resume}><strong>{open?'Your other trials':'Your trials'}</strong>{saved.filter(item=>item!==open).map(s=><Link className="quiet" key={s.id} href={sessionUrl(packId,s.id)}>Started {new Date(s.startedAt).toLocaleString()}</Link>)}</div>}
  {enrollmentOpen&&<p>Starting means you’ve read <a href="#safety">how to stay safe</a> and agree to record your own testnet experience. The app’s team and Trycove read the feedback you send. Your name isn’t included.</p>}
 </div>;
}
