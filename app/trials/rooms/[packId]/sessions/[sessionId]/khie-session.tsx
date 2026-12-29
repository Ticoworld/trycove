'use client';

import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ExternalLink} from 'lucide-react';
import {sendSteps,type WalletSession,type WalletStage} from '../../../../../../lib/trials/wallet-session';
import {reveal,revealed,revealOpened} from '../../../../reveal';
import {QuickFeedback} from './quick-feedback';
import {RemainingTime} from './remaining-time';
import {useKhieSession} from './use-khie-session';
import styles from './khie-session.module.css';

export type KhieGuide={launchUrl:string;connect:string[];blank:string;sample:string;fields:[string,string][]};
const explorer=(hash:string)=>`https://pudge.explorer.nervos.org/transaction/${hash}`;
const ckb=(shannons:string)=>`${(Number(shannons)/1e8).toLocaleString('en',{maximumFractionDigits:3})} CKB`;
const track:{label:string;stages:WalletStage[]}[]=[{label:'Connect',stages:['funding','connect']},{label:'Create',stages:['create']},{label:'Confirm',stages:['sending','done']}];

export function KhieSession({packId,sessionId,appName,network,guide,initial,taskIds,finished,help}:{
  packId:string;sessionId:string;appName:string;network:string;guide:KhieGuide;initial:WalletSession;taskIds:string[];finished:boolean;help:ReactNode;
}) {
  const {endpoint,session,paired,walletCode,problem,offline,resumed,deciding,pair,decide,end,stage,pending}=useKhieSession({packId,sessionId,initial});
  const [reconnect,setReconnect]=useState(false);
  const [note,setNote]=useState('');
  const card=useRef<HTMLElement>(null);
  const body=useRef<HTMLDivElement>(null);
  const requestKey=pending?`${pending.kind}:${pending.hash}`:'';
  const at=track.findIndex(item=>item.stages.includes(stage));
  const room=`/trials/rooms/${encodeURIComponent(packId)}`;
  const rejected=session.approvals.find(item=>item.state==='rejected');
  const connecting=stage==='funding'||stage==='connect'||reconnect&&stage==='create';
  const refused=Boolean(rejected&&!pending&&['connect','create'].includes(stage));
  const view=connecting?'connect':stage;
  const shown=useRef({view,refused});
  const feedback={appName,packId,sessionId,note,onNote:setNote,taskId:taskIds[Math.min(Math.max(at,0),taskIds.length-1)]};

  useEffect(()=>{
    const before=shown.current;
    shown.current={view,refused};
    // A new step starts at its heading, unless the tester is in the middle of writing.
    if((before.view!==view||refused&&!before.refused)&&document.activeElement?.tagName!=='TEXTAREA')reveal(body.current,'start');
  },[view,refused]);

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
      {session.open&&session.expiresAt&&<small><RemainingTime expiresAt={session.expiresAt}/></small>}
    </div>
    <div aria-live="assertive" className={styles.pinned} data-pinned>
      {offline&&<p className={styles.offline}>Trycove lost its connection and is trying again. Nothing you approved is lost.</p>}
      {pending&&<section ref={card} className={styles.approval} aria-labelledby="approval-title">
        <div>
          <h2 id="approval-title">{pending.kind==='connect'?`Let ${appName} use your trial wallet?`:'Create this campaign?'}</h2>
          <p>{pending.kind==='connect'?'It can ask for transactions. You approve each one here.':
            session.campaign?`“${session.campaign.title}” locks ${ckb(session.campaign.capacity)} of test money. The network fee is at most 0.01 CKB.`:'Loading the campaign details…'}</p>
          {problem&&<p role="alert"><b>{problem}</b></p>}
        </div>
        <div className={styles.choices}>
          <button type="button" className="button" data-busy={deciding||undefined} disabled={deciding||pending.kind==='payment'&&!session.campaign} onClick={()=>void decide(pending,true)}>{deciding?'Saving…':'Approve'}</button>
          <button type="button" className="button secondary" disabled={deciding} onClick={()=>void decide(pending,false)}>Reject</button>
        </div>
      </section>}
    </div>
    <div ref={body} className={styles.body}>
      <p className={styles.where}><strong>{appName} trial</strong> {network}</p>
      {at>=0&&<ol className={styles.track} aria-label="Trial progress">{track.map((item,index)=>
        <li key={item.label} data-state={index<at||stage==='done'?'done':index===at?'now':'next'} aria-current={index===at&&stage!=='done'?'step':undefined}>{item.label}</li>)}</ol>}

      {refused&&<p role="status" className={styles.notice}>You rejected the last request. Send it again from {appName} if you change your mind.</p>}
      {problem&&!pending&&!connecting&&<p key={problem} ref={revealed} role="alert" className={styles.notice}>{problem}</p>}

      {connecting&&<section className={styles.step}>
        <h1>Connect your trial wallet</h1>
        <PairForm {...{appName,guide,walletCode,paired}} asked={Boolean(pending)} problem={pending?'':problem} pair={async code=>{const done=await pair(code);if(done)setReconnect(false);return done;}} waiting={stage==='funding'}/>
      </section>}

      {stage==='create'&&!connecting&&<section className={styles.step}>
        <h1>Create a test campaign</h1>
        {pending?<p>{appName} sent your campaign. Check it at the top of this screen, then tap Approve.</p>:<ol className={styles.steps}>
          <li><h2>Go to your {appName} tab</h2></li>
          <li><h2>Fill in the form there</h2>
            <dl className={styles.fields}>{guide.fields.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
            <p>Longer text costs more CKB than your trial wallet has. Emoji and accented letters take more room too.</p>
            <CopyButton text={guide.sample} label="Copy a ready description"/></li>
          <li><h2>Submit it, then count to 15</h2><p>Stay in {appName} while you count. Your phone can pause it if you leave too soon.</p></li>
          <li><h2>Come back here and approve</h2><p>The request appears at the top of this screen.</p></li>
        </ol>}
      </section>}

      {stage==='sending'&&<section className={styles.step}>
        <h1>Creating your campaign</h1>
        <p>Nothing to do now. This takes one to two minutes, and Trycove finishes it even if you close this tab.</p>
        <p>{appName} may keep saying “Creating…”. Don’t submit again.</p>
        <ol className={styles.journey} aria-live="polite">{sendSteps(session).map(item=><li key={item.id} data-state={item.state}>{item.label}</li>)}</ol>
        {resumed&&session.receipt?.status!=='committed'&&<p role="status">Trycove is sending your approved transaction for you. It can’t be created twice.</p>}
        {session.receipt?.status==='unavailable'&&<p role="status">Pudge is slow to answer. Your transaction is saved and Trycove keeps checking.</p>}
      </section>}

      {stage==='done'&&session.receipt&&<Done {...{session,endpoint,appName}} feedback={!finished&&<QuickFeedback {...feedback} finish/>}/>}

      {stage==='closed'&&<section className={styles.step}>
        <h1>This session has ended</h1>
        <p>No campaign was created. The test CKB returns to Trycove by itself.</p>
        <p>You can start again 10 minutes after your last start.</p>
        <a className="button" href={room}>Start a new session</a>
      </section>}

      {!finished&&stage!=='done'&&<details className={styles.more} onToggle={revealOpened}>
        <summary>Something not working?</summary>
        <div className="stack">
          {stage==='create'&&!connecting&&!pending&&<>
            <p>Nothing to approve? Go back to {appName} and count to 15 there, then look here again.</p>
            <p>Still nothing? Reload {appName}, connect again, then submit again.</p>
            <button type="button" className="button secondary" onClick={()=>setReconnect(true)}>Connect again</button>
          </>}
          {help}
          <QuickFeedback {...feedback}/>
        </div>
      </details>}

      {!finished&&['funding','connect','create'].includes(stage)&&<EndTrial end={end}/>}
    </div>
  </div>;
}

function PairForm({appName,guide,walletCode,pair,paired,asked,waiting,problem}:{problem:string;asked:boolean;appName:string;guide:KhieGuide;walletCode:string;
  pair:(code:string)=>Promise<boolean>;paired:boolean;waiting:boolean}) {
  const [code,setCode]=useState('');
  const [busy,setBusy]=useState(false);
  const typed=Boolean(code.trim());
  const result=useRef<HTMLParagraphElement>(null);
  return <>
    <ol className={styles.steps}>
    <li><h2>Open {appName}</h2>
      <a className={typed||paired?'button secondary':'button'} href={guide.launchUrl} target="_blank" rel="noreferrer">Open {appName}<ExternalLink size={17} aria-hidden="true"/></a>
      <p>It opens in a new tab. Keep this one open. If you leave before connecting, your place is kept for 15 minutes.</p></li>
    <li><h2>In {appName}, get your code</h2>
      <p>Tap {guide.connect.map((label,index)=><span key={label}>{index>0&&', then '}<b>{label}</b></span>)}.</p>
      <p className={styles.note}>{guide.blank}</p></li>
    <li><h2>Come back here and paste it</h2>
    <form className={styles.pair} onSubmit={async event=>{
      event.preventDefault();
      setBusy(true);
      if(await pair(code.trim()))setCode('');
      setBusy(false);
      requestAnimationFrame(()=>reveal(result.current));
    }}>
      <label htmlFor="khie-code">Khie pairing code</label>
      <input id="khie-code" value={code} onChange={event=>setCode(event.target.value)} placeholder="Paste the code here" maxLength={8192}
        autoComplete="off" autoCapitalize="none" spellCheck={false}/>
      <button type="submit" className={typed?'button':'button secondary'} data-busy={busy||undefined} disabled={!typed||busy||waiting}>{busy?'Connecting…':'Use this code'}</button>
    </form>
    {problem&&!busy?<p ref={result} role="alert" className={styles.notice}>{problem}</p>:
    <p ref={result} role="status" className={styles.live} data-busy={!asked&&(waiting||busy||paired)||undefined}>{asked?`${appName} is asking now. Answer at the top of this screen.`:waiting?'Adding free test CKB to your trial wallet. About two minutes.':
      busy?'Reaching the app through Khie…':paired?`Paired. Waiting for ${appName} to ask for the connection.`:'Your trial wallet is ready.'}</p>}</li>
    <li><h2>Approve the connection</h2><p>The request appears at the top of this screen.</p></li>
    </ol>
    {walletCode&&!paired&&<details className={styles.more} onToggle={revealOpened}>
      <summary>Pair the other way round</summary>
      <div className="stack">
        <p>If {appName} asks for a wallet code, paste this one there.</p>
        <textarea readOnly rows={3} value={walletCode} aria-label="Trycove wallet pairing code" onFocus={event=>event.currentTarget.select()}/>
        <CopyButton text={walletCode} label="Copy wallet code"/>
      </div>
    </details>}
  </>;
}

function EndTrial({end}:{end:()=>Promise<string>}) {
  const [asking,setAsking]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  if(!asking)return <button type="button" className="button secondary" onClick={()=>setAsking(true)}>End this trial</button>;
  return <section ref={revealed} className={styles.ending} aria-labelledby="end-title">
    <h2 id="end-title">End this trial?</h2>
    <p>Someone else gets your place, and the test CKB goes back. You can’t reopen it.</p>
    <div className={styles.choices}>
      <button type="button" className="button" data-busy={busy||undefined} disabled={busy} onClick={async()=>{setBusy(true);setError('');setError(await end());setBusy(false);}}>{busy?'Ending…':'End it'}</button>
      <button type="button" className="button secondary" disabled={busy} onClick={()=>{setAsking(false);setError('');}}>Keep going</button>
    </div>
    {error&&<p ref={revealed} role="alert">{error}</p>}
  </section>;
}

function CopyButton({text,label}:{text:string;label:string}) {
  const [copied,setCopied]=useState('');
  useEffect(()=>{
    if(!copied)return;
    const timer=setTimeout(()=>setCopied(''),4000);
    return()=>clearTimeout(timer);
  },[copied]);
  return <button type="button" className="button secondary" aria-live="polite" onClick={()=>void navigator.clipboard.writeText(text).then(()=>setCopied('Copied'),()=>setCopied('Couldn’t copy. Tap to try again'))}>{copied||label}</button>;
}

function Done({session,endpoint,appName,feedback}:{session:WalletSession;endpoint:string;appName:string;feedback:ReactNode}) {
  const [error,setError]=useState('');
  const [key,setKey]=useState<'idle'|'busy'|'saved'>('idle');
  const {receipt,campaign,accounting}=session;
  async function saveKey(){
    setError('');
    setKey('busy');
    try{
      const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'export-creator'})});
      if(!response.ok)throw new Error();
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');
      link.href=url;
      link.download='pudge-campaign-creator.key';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setKey('saved');
    }catch{
      setKey('idle');
      setError('The key could not be downloaded. Please try again.');
    }
  }
  return <section className={styles.step}>
    <h1>Your campaign is on Pudge</h1>
    <p>“{campaign?.title}” is live. If your {appName} tab still says “Creating…”, close it.</p>
    <ol className={styles.steps}>
    <li><h2>See your campaign</h2>
    <div className={styles.choices}>
      <a className="button" href={receipt!.campaignUrl!} target="_blank" rel="noreferrer">Open your campaign<ExternalLink size={17} aria-hidden="true"/></a>
      <a className="button secondary" href={explorer(receipt!.hash)} target="_blank" rel="noreferrer">See the transaction<ExternalLink size={17} aria-hidden="true"/></a>
    </div>
    <dl className={styles.fields}>
      <div><dt>In your campaign</dt><dd>{ckb(campaign!.capacity)}</dd></div>
      {accounting&&<><div><dt>Kept for you</dt><dd>{ckb(accounting.retainedShannons)}</dd></div>
        <div><dt>Returned to Trycove</dt><dd>{ckb(accounting.recoveredShannons)}{accounting.sweepTx&&<a className="quiet" href={explorer(accounting.sweepTx)} target="_blank" rel="noreferrer">See return<ExternalLink size={15} aria-hidden="true"/></a>}</dd></div></>}
    </dl></li>
    <li><h2>Save your creator key</h2>
    {accounting?<>
      <p>Import this testnet key into a wallet to manage your campaign later. Anyone with the file can control it.</p>
      <button type="button" className="button secondary" data-busy={key==='busy'||undefined} disabled={key==='busy'} onClick={()=>void saveKey()}>{key==='busy'?'Getting your key…':key==='saved'?'Download again':'Download creator key'}</button>
      {key==='saved'&&<p ref={revealed} role="status">Download started. Look in your downloads for <b>pudge-campaign-creator.key</b>.</p>}
      {error&&<p ref={revealed} role="alert">{error}</p>}
    </>:<p role="status" className={styles.live} data-busy>Returning the leftover test CKB first. Your key is ready after that.</p>}</li>
    {feedback&&<li><h2>Tell {appName} how it went</h2>{feedback}</li>}
    </ol>
  </section>;
}
