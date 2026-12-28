'use client';

import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ExternalLink} from 'lucide-react';
import {sendSteps,type WalletSession,type WalletStage} from '../../../../../../lib/trials/wallet-session';
import {QuickFeedback} from './quick-feedback';
import {RemainingTime} from './remaining-time';
import {useKhieSession} from './use-khie-session';
import styles from './khie-session.module.css';

export type KhieGuide={launchUrl:string;connect:string;notes:string[];fields:[string,string][]};
const explorer=(hash:string)=>`https://pudge.explorer.nervos.org/transaction/${hash}`;
const ckb=(shannons:string)=>`${(Number(shannons)/1e8).toLocaleString('en',{maximumFractionDigits:3})} CKB`;
const track:{label:string;stages:WalletStage[]}[]=[{label:'Connect',stages:['funding','connect']},{label:'Create',stages:['create']},{label:'Confirm',stages:['sending','done']}];

export function KhieSession({packId,sessionId,appName,network,guide,initial,taskIds,finished,help}:{
  packId:string;sessionId:string;appName:string;network:string;guide:KhieGuide;initial:WalletSession;taskIds:string[];finished:boolean;help:ReactNode;
}) {
  const {endpoint,session,paired,walletCode,problem,offline,resumed,deciding,pair,decide,stage,pending}=useKhieSession({packId,sessionId,initial});
  const [reconnect,setReconnect]=useState(false);
  const card=useRef<HTMLElement>(null);
  const requestKey=pending?`${pending.kind}:${pending.hash}`:'';
  const at=track.findIndex(item=>item.stages.includes(stage));
  const room=`/trials/rooms/${encodeURIComponent(packId)}`;
  const rejected=session.approvals.find(item=>item.state==='rejected');
  const connecting=stage==='funding'||stage==='connect'||reconnect&&stage==='create';

  useEffect(()=>{
    if(!requestKey)return;
    // The request usually arrives while the tester is looking at the other tab.
    const title=document.title;
    document.title=`Approve in Trycove · ${appName}`;
    card.current?.scrollIntoView({block:'nearest'});
    return()=>{document.title=title;};
  },[requestKey,appName]);

  return <div className={styles.room} data-focus-mode>
    <div className={styles.bar}>
      <a className="back" href={room}>Back to trial</a>
      <strong>{appName}</strong><span>{network}</span>
      {session.open&&session.expiresAt&&<small><RemainingTime expiresAt={session.expiresAt}/></small>}
    </div>
    <div aria-live="assertive" className={styles.pinned}>
      {pending&&<section ref={card} className={styles.approval} aria-labelledby="approval-title">
        <div>
          <h2 id="approval-title">{pending.kind==='connect'?`Let ${appName} use your trial wallet?`:'Create this campaign?'}</h2>
          <p>{pending.kind==='connect'?'It can ask for transactions. You approve each one here.':
            session.campaign?`“${session.campaign.title}” locks ${ckb(session.campaign.capacity)} of test money. The network fee is at most 0.01 CKB.`:'Loading the campaign details…'}</p>
        </div>
        <div className={styles.choices}>
          <button type="button" className="button" disabled={deciding||pending.kind==='payment'&&!session.campaign} onClick={()=>void decide(pending,true)}>{deciding?'Saving…':'Approve'}</button>
          <button type="button" className="button secondary" disabled={deciding} onClick={()=>void decide(pending,false)}>Reject</button>
        </div>
      </section>}
    </div>
    <div className={styles.body}>
      {at>=0&&<ol className={styles.track} aria-label="Trial progress">{track.map((item,index)=>
        <li key={item.label} data-state={index<at||stage==='done'?'done':index===at?'now':'next'} aria-current={index===at&&stage!=='done'?'step':undefined}>{item.label}</li>)}</ol>}

      {connecting&&<section className={styles.step}>
        <h1>Connect your trial wallet</h1>
        <PairForm {...{appName,guide,walletCode,paired}} pair={async code=>{const done=await pair(code);if(done)setReconnect(false);return done;}} waiting={stage==='funding'}/>
      </section>}

      {stage==='create'&&!connecting&&<section className={styles.step}>
        <h1>Create a test campaign</h1>
        <p>{pending?'Check the request above, then approve it.':`Fill in the form in your ${appName} tab and submit it. Then wait here: your approval shows up within about 30 seconds.`}</p>
        <dl className={styles.fields}>{guide.fields.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      </section>}

      {stage==='sending'&&<section className={styles.step}>
        <h1>Creating your campaign</h1>
        <p>Usually one to two minutes. Stay here or close the tab, Trycove finishes it. {appName} may keep saying “Creating…”: ignore that and don’t submit again.</p>
        <ol className={styles.journey} aria-live="polite">{sendSteps(session).map(item=><li key={item.id} data-state={item.state}>{item.label}</li>)}</ol>
        {resumed&&session.receipt?.status!=='committed'&&<p role="status">Trycove is sending your approved transaction for you. It can’t be created twice.</p>}
        {session.receipt?.status==='unavailable'&&<p role="status">Pudge is slow to answer. Your transaction is saved and Trycove keeps checking.</p>}
      </section>}

      {stage==='done'&&session.receipt&&<Done {...{session,endpoint,appName}}/>}

      {stage==='closed'&&<section className={styles.step}>
        <h1>This session has ended</h1>
        <p>No campaign was created. The test CKB returns to Trycove by itself.</p>
        <a className="button" href={room}>Start a new session</a>
      </section>}

      {rejected&&!pending&&['connect','create'].includes(stage)&&<p role="status">You rejected the last request. Send it again from {appName} if you change your mind.</p>}
      {problem&&<p role="alert">{problem}</p>}
      {offline&&<p role="status">Trycove lost its connection and is trying again. Nothing you approved is lost.</p>}

      {!finished&&<details className={styles.more}>
        <summary>{stage==='done'?'Tell us how it went':'Something not working?'}</summary>
        <div className="stack">
          {stage==='create'&&!connecting&&!pending&&<>
            <p>Submitted over a minute ago and nothing to approve? Connect again, then submit again in {appName}.</p>
            <button type="button" className="button secondary" onClick={()=>setReconnect(true)}>Connect again</button>
          </>}
          {stage!=='done'&&help}
          <QuickFeedback packId={packId} sessionId={sessionId} taskId={taskIds[Math.min(Math.max(at,0),taskIds.length-1)]} finish={stage==='done'}/>
        </div>
      </details>}
    </div>
  </div>;
}

function PairForm({appName,guide,walletCode,pair,paired,waiting}:{appName:string;guide:KhieGuide;walletCode:string;
  pair:(code:string)=>Promise<boolean>;paired:boolean;waiting:boolean}) {
  const [code,setCode]=useState('');
  const [busy,setBusy]=useState(false);
  const [copied,setCopied]=useState(false);
  const typed=Boolean(code.trim());
  return <>
    <div className={styles.launch}>
      <a className={typed||paired?'button secondary':'button'} href={guide.launchUrl} target="_blank" rel="noreferrer">Open {appName}<ExternalLink size={17} aria-hidden="true"/></a>
      <p>{guide.connect}</p>
    </div>
    <form className={styles.pair} onSubmit={async event=>{
      event.preventDefault();
      setBusy(true);
      if(await pair(code.trim()))setCode('');
      setBusy(false);
    }}>
      <label htmlFor="khie-code">Khie pairing code</label>
      <input id="khie-code" value={code} onChange={event=>setCode(event.target.value)} placeholder="Paste the code here" maxLength={8192}
        autoComplete="off" autoCapitalize="none" spellCheck={false}/>
      <button type="submit" className={typed?'button':'button secondary'} disabled={!typed||busy||waiting}>{busy?'Connecting…':'Connect wallet'}</button>
    </form>
    <p role="status" className={styles.live} data-busy={waiting||busy||paired||undefined}>{waiting?'Adding test CKB to your wallet. This takes about two minutes.':
      busy?'Reaching the app through Khie…':paired?`Paired. Waiting for ${appName} to ask for the connection.`:'Your wallet is funded and ready.'}</p>
    <p className={styles.note}>{guide.notes.join(' ')}</p>
    {walletCode&&!paired&&<details className={styles.more}>
      <summary>Pair the other way round</summary>
      <div className="stack">
        <p>If {appName} asks for a wallet code, paste this one there.</p>
        <textarea readOnly rows={3} value={walletCode} aria-label="Trycove wallet pairing code" onFocus={event=>event.currentTarget.select()}/>
        <button type="button" className="button secondary" onClick={()=>void navigator.clipboard.writeText(walletCode).then(()=>setCopied(true),()=>{})}>{copied?'Copied':'Copy wallet code'}</button>
      </div>
    </details>}
  </>;
}

function Done({session,endpoint,appName}:{session:WalletSession;endpoint:string;appName:string}) {
  const [error,setError]=useState('');
  const {receipt,campaign,accounting}=session;
  async function saveKey(){
    setError('');
    try{
      const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'export-creator'})});
      if(!response.ok)throw new Error();
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');
      link.href=url;
      link.download='pudge-campaign-creator.key';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch{setError('The key could not be downloaded. Please try again.');}
  }
  return <section className={styles.step}>
    <h1>Your campaign is on Pudge</h1>
    <p>“{campaign?.title}” is live. If your {appName} tab still says “Creating…”, close it.</p>
    <div className={styles.choices}>
      <a className="button" href={receipt!.campaignUrl!} target="_blank" rel="noreferrer">Open your campaign<ExternalLink size={17} aria-hidden="true"/></a>
      <a className="button secondary" href={explorer(receipt!.hash)} target="_blank" rel="noreferrer">See the transaction<ExternalLink size={17} aria-hidden="true"/></a>
    </div>
    <dl className={styles.fields}>
      <div><dt>In your campaign</dt><dd>{ckb(campaign!.capacity)}</dd></div>
      {accounting&&<><div><dt>Kept for you</dt><dd>{ckb(accounting.retainedShannons)}</dd></div>
        <div><dt>Returned to Trycove</dt><dd>{ckb(accounting.recoveredShannons)}{accounting.sweepTx&&<a className="quiet" href={explorer(accounting.sweepTx)} target="_blank" rel="noreferrer">See return<ExternalLink size={15} aria-hidden="true"/></a>}</dd></div></>}
    </dl>
    {accounting?<div className={styles.keep}>
      <h2>Keep control of it</h2>
      <p>Save this testnet key and import it into a wallet to manage your campaign later. Anyone with the file can control it.</p>
      <button type="button" className="button secondary" onClick={()=>void saveKey()}>Download creator key</button>
      {error&&<p role="alert">{error}</p>}
    </div>:<p role="status" className={styles.live} data-busy>Returning the leftover test CKB. Your creator key is ready after that.</p>}
  </section>;
}
