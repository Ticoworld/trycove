'use client';

import {useEffect,useState,type ReactNode} from 'react';
import styles from './studio.module.css';

type Kind='connect'|'payment';
type Status='pending'|'approved'|'rejected';
type RoomState={
 approvals:{kind:Kind;state:Status}[];
 receipt?:{hash:string;confirmed:boolean};
};

export function QuotaCellApproval({packId,sessionId,launchUrl,initial,children}:{
 packId:string;sessionId:string;launchUrl:string|null;initial:RoomState;children?:ReactNode;
}) {
 const endpoint=`/trials/rooms/${encodeURIComponent(packId)}/sessions/${encodeURIComponent(sessionId)}/wallet/approvals`;
 const [room,setRoom]=useState(initial);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let active=true;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let running=false;
  const controller=new AbortController();
  const poll=async()=>{
   if(!active||running||document.hidden)return;
   clearTimeout(timer);
   running=true;
   let delay=2500;
   try{
    const query=new URLSearchParams({packId,sessionId,receipt:'1'});
    const response=await fetch(endpoint+'?'+query,{cache:'no-store',signal:controller.signal});
    if(!response.ok){if(active)setError('Could not check this trial. Reload to try again.');return;}
    const value:RoomState=await response.json();
    if(!active)return;
    setRoom(value);
    if(value.receipt)delay=value.receipt.confirmed?0:10000;
   }catch{if(active)delay=5000;}
   finally{
    running=false;
    if(active&&delay)timer=setTimeout(()=>void poll(),delay);
   }
  };
  const visible=()=>{if(!document.hidden)void poll();};
  document.addEventListener('visibilitychange',visible);
  void poll();
  return ()=>{active=false;controller.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',visible);};
 },[endpoint,packId,sessionId,refresh]);
 const pending=launchUrl&&room?.approvals.find(item=>item.state==='pending');
 const connected=room?.approvals.some(item=>item.kind==='connect'&&item.state==='approved');
 const rejected=room?.approvals.some(item=>item.state==='rejected');
 async function decide(kind:Kind,decision:'approved'|'rejected'){
  setBusy(true);setError('');
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({packId,sessionId,kind,decision})});
   if(!response.ok&&response.status!==409)throw new Error();
   setRoom(previous=>previous&&({...previous,approvals:previous.approvals.filter(item=>item.kind!==kind)}));
  }catch{setError('Could not save your decision. Please try again.');}
  finally{setBusy(false);setRefresh(previous=>previous+1);}
 }

 return <div className={styles.integrated}>
  <section className={styles.walletPanel} data-pinned aria-label="Trycove wallet" aria-live="polite">
  {room?.receipt?.confirmed ? <>
   <h2>Payment confirmed</h2><p>QuotaCell paid 61 CKB on Pudge testnet.</p>
   <a href={`https://pudge.explorer.nervos.org/transaction/${room.receipt.hash}`} target="_blank" rel="noreferrer">View payment receipt</a>
   {children&&<details><summary>Leave optional feedback</summary>{children}</details>}
  </> : room?.receipt ? <p>Waiting for Pudge to confirm the payment. You can return to this page for the receipt.</p> :
  pending ? <>
   <h2>{pending.kind==='connect'?'Connect the trial wallet?':'Approve the 61 CKB testnet payment?'}</h2>
   <p>{pending.kind==='connect'?'QuotaCell will use the wallet prepared for this trial.':'QuotaCell will pay the Pocket’s approved recipient on Pudge testnet.'}</p>
   <div>
    <button className="button" disabled={busy} onClick={()=>void decide(pending.kind,'approved')} data-busy={busy||undefined}>{busy?'Saving…':'Approve'}</button>{' '}
    <button className="button secondary" disabled={busy} onClick={()=>void decide(pending.kind,'rejected')}>Reject</button>
   </div>
  </> : rejected ? <p>You rejected the request. Send it again from QuotaCell below if you change your mind.</p> : launchUrl ? connected ? <>
   <h2>Step 2 of 2: Send the payment</h2>
   <p>In QuotaCell below, send the 61 CKB payment. Then approve it here, in this box.</p>
  </> : <>
   <h2>Step 1 of 2: Connect the wallet</h2>
   <p>In QuotaCell below, connect the wallet. Then approve it here, in this box.</p>
  </> :
   <p>Prepared access has expired. You can still view a completed payment here.</p>}
  {error&&<p role="alert">{error}</p>}
  </section>
  {launchUrl&&<iframe className={styles.receiver} title="QuotaCell" src={launchUrl}
   sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"/>}
 </div>;
}
