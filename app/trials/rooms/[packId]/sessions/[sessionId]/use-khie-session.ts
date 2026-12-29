'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {needsResume,walletStage,type WalletApproval,type WalletSession} from '../../../../../../lib/trials/wallet-session';
import type {KhieRequest,KhieWallet} from './khie-wallet';

const pollMs={funding:5000,connect:8000,create:6000,sending:3500,done:6000,closed:0};

class Refused extends Error {}

/** Keeps one session's wallet, approvals and approved transaction moving, and reports where it has got to. */
export function useKhieSession({packId,sessionId,initial}:{packId:string;sessionId:string;initial:WalletSession}) {
  const endpoint=`/trials/rooms/${encodeURIComponent(packId)}/sessions/${encodeURIComponent(sessionId)}/wallet/requests`;
  const [session,setSession]=useState(initial);
  const [paired,setPaired]=useState(false);
  const [walletCode,setWalletCode]=useState('');
  const [problem,setProblem]=useState('');
  const [offline,setOffline]=useState(false);
  const [resumed,setResumed]=useState(false);
  const [deciding,setDeciding]=useState(false);
  const latest=useRef(initial);
  const pairedNow=useRef(false);
  const watchers=useRef(new Set<()=>void>());
  const wake=useRef<()=>void>(()=>{});
  const wallet=useRef<Promise<KhieWallet>|null>(null);
  const applicationWaiting=useRef(false);
  const approvedAt=useRef(0);

  const publish=useCallback((next:WalletSession)=>{
    // Only a tab that is open while the decision is made has an application waiting on the other end.
    if(!approvedAt.current&&next.approvals.some(item=>item.kind==='payment'&&item.state==='approved'))approvedAt.current=Date.now();
    latest.current=next;
    setSession(next);
    for(const watcher of [...watchers.current])watcher();
  },[]);
  const setApproval=useCallback((approval:WalletApproval,campaign=latest.current.campaign)=>publish({...latest.current,campaign,
    approvals:[...latest.current.approvals.filter(item=>item.kind!==approval.kind),approval]}),[publish]);
  const post=useCallback(async(body:object,signal?:AbortSignal)=>{
    const limit=AbortSignal.timeout(30_000);
    const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),
      signal:signal?AbortSignal.any([signal,limit]):limit});
    const result=await response.json().catch(()=>({}));
    if(response.ok)return result;
    const message=result.error??'Trycove could not reach the wallet.';
    throw response.status<500?new Refused(message):new Error(message);
  },[endpoint]);

  useEffect(()=>{
    let active=true,timer:ReturnType<typeof setTimeout>|undefined,running=false,again=false,misses=0;
    const controller=new AbortController();
    async function step(){
      if(!active)return;
      if(running){again=true;return;}
      clearTimeout(timer);
      const before=walletStage(latest.current,pairedNow.current);
      if(document.hidden&&['connect','closed'].includes(before))return;
      running=true;
      try{
        const current=latest.current;
        if(before==='funding'||before==='done'&&!current.recovered)await post({action:'advance'},controller.signal).catch(()=>{});
        if(needsResume(current,Date.now()-approvedAt.current,applicationWaiting.current)){
          setResumed(true);
          const hash=current.approvals.find(item=>item.kind==='payment')?.hash;
          await post({action:'resume-payment',hash},controller.signal)
            .then(()=>active&&setProblem(''),error=>{if(active&&error instanceof Refused)setProblem(error.message);});
        }
        const response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)])});
        if(!response.ok)throw new Error();
        const next:WalletSession=await response.json();
        if(!active)return;
        misses=0;
        setOffline(false);
        publish(next);
      }catch{
        if(active&&++misses>=2)setOffline(true);
      }finally{
        running=false;
        const now=walletStage(latest.current,pairedNow.current);
        const delay=now==='done'&&latest.current.recovered?0:pollMs[now];
        if(active&&(again||delay))timer=setTimeout(()=>void step(),again?0:delay);
        again=false;
      }
    }
    wake.current=()=>void step();
    const visible=()=>{if(!document.hidden)void step();};
    document.addEventListener('visibilitychange',visible);
    void step();
    return()=>{active=false;controller.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',visible);};
  },[endpoint,post,publish]);

  const approve=useCallback(async(request:KhieRequest,signal?:AbortSignal)=>{
    const {kind}=request;
    let saved:{state:WalletApproval['state'];hash?:string;campaign?:WalletSession['campaign']}|undefined;
    for(let attempt=0;!saved;attempt++){
      try{saved=await post(kind==='connect'?{action:kind}:{action:kind,transaction:request.transaction},signal);}
      catch(error){
        // Khie keeps the first answer it gets, so ride out a dropped connection before giving one.
        if(error instanceof Refused||signal?.aborted||attempt>=5){
          setProblem(error instanceof Refused?error.message:'Trycove could not save that request. Send it from the app again.');
          throw error;
        }
        await new Promise(resolve=>setTimeout(resolve,2000));
      }
    }
    setProblem('');
    const hash=saved.hash??null;
    if(kind==='payment')applicationWaiting.current=true;
    setApproval({kind,state:saved.state,hash},saved.campaign);
    const decided=()=>latest.current.approvals.find(item=>item.kind===kind&&item.hash===hash&&item.state!=='pending');
    const approved=await new Promise<boolean>(resolve=>{
      const check=()=>{
        const found=decided();
        if(!found&&!signal?.aborted)return;
        watchers.current.delete(check);
        resolve(found?.state==='approved');
      };
      watchers.current.add(check);
      signal?.addEventListener('abort',check,{once:true});
      check();
    });
    if(!approved&&kind==='payment')applicationWaiting.current=false;
    return approved;
  },[post,setApproval]);

  const ready=session.open&&session.funding==='paid';
  const {resourceId}=session;
  useEffect(()=>{
    if(!ready)return;
    let live=true;
    const opening=import('./khie-wallet').then(({openKhieWallet})=>openKhieWallet({packId,sessionId,resourceId},{
      approve,code:setWalletCode,
      problem:message=>{if(live)setProblem(message);},
      paired:value=>{if(!live)return;pairedNow.current=value;setPaired(value);wake.current();},
    }));
    wallet.current=opening;
    void opening.catch(()=>{if(live)setProblem('The wallet connection could not start. Reload this page.');});
    return()=>{
      live=false;
      wallet.current=null;
      pairedNow.current=false;
      setPaired(false);
      void opening.then(value=>value.dispose()).catch(()=>{});
    };
  },[ready,packId,sessionId,resourceId,approve]);

  const pair=async(code:string)=>{
    setProblem('');
    const connected=await wallet.current?.then(value=>value.pair(code)).catch(()=>false);
    if(!connected)setProblem('That code didn’t connect. Copy a fresh one from the app and try again.');
    return Boolean(connected);
  };
  const decide=async(approval:WalletApproval,yes:boolean)=>{
    setDeciding(true);
    setProblem('');
    try{
      const result=await post({action:'decide',kind:approval.kind,hash:approval.hash,approve:yes});
      setApproval({...approval,state:result.state});
    }catch(error){setProblem(error instanceof Refused?error.message:'Your answer wasn’t saved. Please try again.');}
    finally{setDeciding(false);wake.current();}
  };
  /** Resolves with what went wrong, or nothing once the trial has ended. */
  const end=async()=>{
    try{
      await post({action:'end'});
      setProblem('');
      publish({...latest.current,open:false});
      return '';
    }catch(error){
      wake.current();
      return error instanceof Refused?error.message:'The trial didn’t end. Please try again.';
    }
  };
  const connected=paired&&session.approvals.some(item=>item.kind==='connect'&&item.state==='approved');
  return {endpoint,session,paired,walletCode,problem,offline,resumed,deciding,pair,decide,end,stage:walletStage(session,connected),
    pending:session.open?session.approvals.find(item=>item.state==='pending'):undefined};
}
