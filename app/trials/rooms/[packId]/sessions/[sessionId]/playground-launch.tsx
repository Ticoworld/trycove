'use client';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {beginPlayground} from './actions';

type LaunchPhase='idle'|'preparing'|'connecting'|'confirmed'|'failed';
type LaunchResult=Extract<Awaited<ReturnType<typeof beginPlayground>>,{token:string}>;
const subscribeToHydration=()=>()=>{};

export function PlaygroundLaunch({packId,sessionId,launchUrl,label,provision=false}:{packId:string;sessionId:string;launchUrl:string;label:string;provision?:boolean}) {
 const hydrated=useSyncExternalStore(subscribeToHydration,()=>true,()=>false);
 const [phase,setPhase]=useState<LaunchPhase>('idle');
 const [error,setError]=useState('');
 const target=useRef<Window|null>(null);
 const ticket=useRef<{token:string;origin:string;expiresAt:string}|null>(null);
 const guide=useRef<Pick<LaunchResult,'guide'|'returnPath'>|null>(null);
 const ready=useRef(false);
 const waitingForActivation=useRef(false);
 const launchId=useRef('');
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const closedCheck=useRef<ReturnType<typeof setInterval>|null>(null);
 function clearWaiting(){if(timer.current)clearTimeout(timer.current);if(closedCheck.current)clearInterval(closedCheck.current);timer.current=null;closedCheck.current=null;waitingForActivation.current=false;}
 function fail(message:string){clearWaiting();ticket.current=null;setPhase('failed');setError(message);}
 function deliver(){
  if(!target.current||!ticket.current||!ready.current)return;
  if(Date.parse(ticket.current.expiresAt)<=Date.now()){fail('The access ticket expired before the application connected. Retry to prepare access again.');return;}
  target.current.postMessage({type:'trycove-playground-handoff',token:ticket.current.token,launchId:launchId.current},ticket.current.origin);
  ticket.current=null;
  setPhase('connecting');
 }
 useEffect(()=>{
  const expectedOrigin=new URL(launchUrl).origin;
  const onMessage=(event:MessageEvent)=>{
   if(event.source!==target.current||event.origin!==expectedOrigin)return;
   if(event.data?.type==='trycove-playground-ready'&&event.data?.version===1&&waitingForActivation.current){ready.current=true;deliver();return;}
   if(event.data?.launchId!==launchId.current||!waitingForActivation.current)return;
   if(event.data?.type==='trycove-playground-activated'){
    clearWaiting();setPhase('confirmed');setError('');
    const current=guide.current;
    if(current&&target.current&&!target.current.closed)target.current.postMessage({type:'trycove-trial-guide',version:1,launchId:launchId.current,guide:{...current.guide,returnUrl:current.returnPath}},expectedOrigin);
   }else if(event.data?.type==='trycove-playground-failed')fail('The application received the ticket but could not activate access. Retry or resume the same trial session.');
  };
  window.addEventListener('message',onMessage);
  return()=>{window.removeEventListener('message',onMessage);clearWaiting();};
 },[launchUrl]);
 async function open(){
  setError('');ready.current=false;ticket.current=null;guide.current=null;launchId.current=crypto.randomUUID();
  const targetUrl=new URL(launchUrl);
  targetUrl.searchParams.set('trycove_handoff','1');
  targetUrl.searchParams.set('trycove_return',window.location.pathname);
  const reuse=target.current&&!target.current.closed?target.current:null;
  const popup=reuse??window.open(targetUrl.href,'trycove-prepared-access');
  if(!popup){setPhase('failed');setError('The application window was blocked. Allow pop-ups for Trycove, then retry.');return;}
  target.current=popup;waitingForActivation.current=true;setPhase('preparing');
  timer.current=setTimeout(()=>fail('The application did not confirm access in time. Return here and resume access to retry.'),60000);
  closedCheck.current=setInterval(()=>{if(popup.closed)fail('The application window closed before access was confirmed. Reopen it with Resume access.');},500);
  if(reuse)try{reuse.location.assign(targetUrl.href);}catch{fail('The existing application window could not be reused. Retry access from this trial session.');return;}
  const form=new FormData();form.set('packId',packId);form.set('sessionId',sessionId);
  if(provision)form.set('provision','1');
  try {
   const result=await beginPlayground(form);
   if(!waitingForActivation.current)return;
   const blocked=typeof result==='object'&&result!==null&&'blocked' in result ? (result as {blocked?:string}).blocked : undefined;
   if(blocked){fail(blocked);return;}
   if(!result||result.launchUrl!==launchUrl||result.origin!==new URL(launchUrl).origin){fail('Trycove could not prepare application access. Retry this trial session.');return;}
   if(Date.parse(result.expiresAt)<=Date.now()){fail('The access ticket expired before the application connected. Retry to prepare access again.');return;}
   ticket.current=result;guide.current={guide:result.guide,returnPath:result.returnPath};deliver();
  }catch{if(waitingForActivation.current)fail('Trycove could not prepare application access. Check the connection and retry.');}
 }
 const buttonLabel=phase==='preparing'?'Preparing access…':phase==='connecting'?'Connecting to application…':phase==='confirmed'?'Resume access':phase==='failed'&&error.includes('blocked')?'Retry connection':label;
 return <><button type="button" className="studio-launch" onClick={open} disabled={!hydrated||phase==='preparing'||phase==='connecting'}>{buttonLabel}</button>
  {phase==='confirmed'&&<p role="status">Access confirmed. Follow the guide in the application. Return here to record task outcomes and feedback. If access is lost, use Resume access.</p>}
  {phase==='failed'&&<p role="alert">{error} <button type="button" className="studio-launch" onClick={open}>Retry or resume access</button></p>}
  {phase==='preparing'&&<p role="status">Preparing your authorized trial access…</p>}
  {phase==='connecting'&&<p role="status">Waiting for the application to confirm access. You can return here and retry if it does not connect.</p>}
 </>;
}
