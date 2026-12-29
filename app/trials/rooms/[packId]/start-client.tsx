'use client';
import Link from 'next/link';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {startGuidedTrial} from './actions';
import styles from './room.module.css';
type SavedSession={id:string;startedAt:string};
const valid=(x:unknown):x is SavedSession=>!!x&&typeof x==='object'&&typeof (x as SavedSession).id==='string'&&/^[A-Za-z0-9_-]{16,40}$/.test((x as SavedSession).id)&&typeof (x as SavedSession).startedAt==='string';
const subscribeToHydration=()=>()=>{};
export function GuidedTrialStart({packId,enrollmentOpen,applicationName,previewProtected=false,publicEntry=false}:{packId:string;enrollmentOpen:boolean;applicationName?:string;previewProtected?:boolean;publicEntry?:boolean}){
 const hydrated=useSyncExternalStore(subscribeToHydration,()=>true,()=>false);
 const [previewCode,setPreviewCode]=useState('');const guard=useRef(false);const [busy,setBusy]=useState(false);const [saved,setSaved]=useState<SavedSession[]>([]);const [error,setError]=useState('');const [direct,setDirect]=useState('');
 useEffect(()=>{let active=true;async function check(){try{const data:unknown=JSON.parse(localStorage.getItem(`trycove-guided-trials:${packId}`)??'[]');if(!Array.isArray(data))return;const entries=data.filter(valid);const checked=await Promise.all(entries.map(async item=>{try{const response=await fetch(`/trials/rooms/${encodeURIComponent(packId)}/sessions/${item.id}`,{cache:'no-store'});return response.ok?item:null}catch{return null}}));if(active)setSaved(checked.filter((x):x is SavedSession=>x!==null))}catch{}}void check();return()=>{active=false}},[packId]);
 async function begin(){
  if(guard.current||direct)return;
  guard.current=true;setBusy(true);setError('');
  try{
   const session=await startGuidedTrial(packId,true,previewCode);
   if(!session){
    guard.current=false;setBusy(false);
    setError(publicEntry?'Prepared test access is at capacity or this connection has reached its limit. Please try again later.':'Enter the preview access code to start.');
    return;
   }
   const url=`/trials/rooms/${encodeURIComponent(packId)}/sessions/${session.sessionId}`;
   setDirect(url);
   try {
    const key=`trycove-guided-trials:${packId}`;
    const value:unknown=JSON.parse(localStorage.getItem(key)??'[]');
    const entries=Array.isArray(value)?value.filter(valid):[];
    localStorage.setItem(key,JSON.stringify([{id:session.sessionId,startedAt:session.startedAt},...entries.filter(x=>x.id!==session.sessionId)].slice(0,12)));
   } catch { /* The session still opens if browser storage is disabled. */ }
   window.location.assign(url);
  }catch{guard.current=false;setBusy(false);setError('That didn’t start. Try again.');}
 }
 return <div className={styles.start}>
  {enrollmentOpen&&previewProtected&&<label>Preview access code <input type="password" value={previewCode} onChange={event=>setPreviewCode(event.target.value)} autoComplete="off" maxLength={128}/></label>}
  {enrollmentOpen&&<button type="button" className="button" onClick={begin} disabled={!hydrated||busy||!!direct}>{busy?'Starting…':publicEntry&&applicationName?`Try ${applicationName}`:'Start'}</button>}
  {direct&&<p role="status">Your session is ready. <a href={direct}>Open your session</a></p>}
  {error&&<p role="alert">{error}</p>}
  {saved.length>0&&<div className={styles.resume}><strong>Carry on</strong>{saved.map(s=><Link className="quiet" key={s.id} href={`/trials/rooms/${encodeURIComponent(packId)}/sessions/${s.id}`}>Started {new Date(s.startedAt).toLocaleString()}</Link>)}</div>}
  {enrollmentOpen&&<p>Starting means you’ve read <a href="#safety">how to stay safe</a> and agree to record your own testnet experience. The app’s team and Trycove read the feedback you send. Your name isn’t included.</p>}
 </div>;
}
