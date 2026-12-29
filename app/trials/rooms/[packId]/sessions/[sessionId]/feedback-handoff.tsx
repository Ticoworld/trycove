'use client';
import {useState} from 'react';
import {publishFeedbackReport,revokeFeedbackReport} from './handoff-actions';
import {requestOriginLabel} from '../../../../../../lib/trials/room-definitions';

 type Item={taskId:string;title:string;outcome:string;note:string;expected?:string;failureEvidence:string};
const outcomeLabel=(value:string)=>value==='completed'?'It worked':value==='failed'?'Something failed':value==='stuck'?'Got stuck':value==='skipped'?"Couldn't try":'Not recorded';
type SentReport={id:string;url:string;exportUrl:string};
/** What the owner has already received, with the tester's way to take it back. */
export function SentFeedback({productName,sessionId,reports}:{productName:string;sessionId:string;reports:SentReport[]}){
 const [taken,setTaken]=useState<string[]>([]);const [copied,setCopied]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 async function takeBack(id:string){setBusy(true);setError('');const result=await revokeFeedbackReport({sessionId,reportId:id}).catch(()=>({ok:false as const,error:'That didn’t work. Please try again.'}));setBusy(false);if(!result.ok){setError(result.error);return}setTaken(x=>[...x,id])}
 return <section className="section handoff-panel" aria-labelledby="sent-feedback-title">
  <h2 id="sent-feedback-title">Your feedback to {productName}</h2>
  {reports.map(r=>taken.includes(r.id)?<p key={r.id} role="status">Taken back. {productName} can’t open it any more.</p>:<div key={r.id} className="stack">
   <p>Sent. {productName}’s team and Trycove can read it. Your name isn’t included.</p>
   <div className="bar"><a className="button secondary" href={r.url}>See what was sent</a>
    <button type="button" className="button secondary" onClick={()=>void navigator.clipboard.writeText(new URL(r.url,window.location.origin).href).then(()=>setCopied(r.id),()=>{})}>{copied===r.id?'Copied':'Copy link'}</button>
    <a className="button secondary" href={r.exportUrl}>Download as a file</a>
    <button type="button" className="button secondary" disabled={busy} onClick={()=>void takeBack(r.id)}>{busy?'Taking it back…':'Take it back'}</button></div>
  </div>)}
  {error&&<p role="alert">{error}</p>}
 </section>
}
export function FeedbackHandoff({productName,packId,sessionId,items,request,requestKind,requestVerification,sourceUrl,startedAt,completedAt,environment,versionLimitations,prerequisites,existingReports}:{productName:string;packId:string;sessionId:string;items:Item[];request:string;requestKind:string;requestVerification?:string;sourceUrl?:string;startedAt:string;completedAt:string;environment:string;versionLimitations:string;prerequisites:string[];existingReports:Array<{id:string;createdAt:string;revoked:boolean;url:string;exportUrl:string}>}){
 const [selected,setSelected]=useState<string[]>([]);const [preview,setPreview]=useState(false);const [published,setPublished]=useState<string|null>(null);const [exportUrl,setExportUrl]=useState<string|null>(null);const [revoked,setRevoked]=useState<string[]>([]);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const written=items.filter(x=>x.note.trim()||x.failureEvidence.trim());
 const included=items.filter(x=>selected.includes(x.taskId)&&(x.note.trim()||x.failureEvidence.trim()));
 async function publish(){setBusy(true);setError('');const result=await publishFeedbackReport({packId,sessionId,approvedTaskIds:selected});setBusy(false);if(!result.ok){setError(result.error);return}setPublished(new URL(result.url,window.location.origin).toString());setExportUrl(result.exportUrl)}
 async function revoke(id:string){setBusy(true);setError('');const result=await revokeFeedbackReport({sessionId,reportId:id});setBusy(false);if(!result.ok){setError(result.error);return}setRevoked(x=>[...x,id])}
 return <section className="section handoff-panel" aria-labelledby="feedback-report-title">
  <div className="handoff-heading"><div><h2 id="feedback-report-title">Tell {productName} how it went</h2></div><p>Your answers stay private. Make a report link to send them, and choose which of your notes go in it.</p></div>
  {written.length?<div className="handoff-approval"><h3>Notes to include</h3>{written.map(item=><label key={item.taskId} className="handoff-note-option"><input type="checkbox" checked={selected.includes(item.taskId)} disabled={(!item.note.trim()&&!item.failureEvidence.trim())||busy||!!published} onChange={e=>setSelected(s=>e.target.checked?[...s,item.taskId]:s.filter(id=>id!==item.taskId))}/><span><strong>{item.title}</strong><small>{[item.note,item.failureEvidence].filter(Boolean).join(' · ')}</small></span></label>)}</div>:<p className="form-note">You didn’t write notes, so the report shows only how each step went.</p>}
  <button className="button" type="button" disabled={busy||!!published} onClick={()=>{setPreview(true);setError('')}}>See the report</button>
  {preview&&<div className="handoff-preview"><h3>{productName} trial report</h3><p><strong>They asked</strong> “{request}”</p><p className="form-note">{requestOriginLabel({kind:requestKind==='externally-sourced'?'externally-sourced':'builder-declared',verification:requestVerification})}</p>{sourceUrl&&<p><a href={sourceUrl} target="_blank" rel="noreferrer">Open public source ↗</a></p>}<h4>Steps</h4><ul>{items.map(x=><li key={x.taskId}><strong>{x.title} — {outcomeLabel(x.outcome)}</strong>{selected.includes(x.taskId)&&x.note.trim()&&<p>“{x.note}”</p>}{selected.includes(x.taskId)&&x.failureEvidence.trim()&&<p><strong>What you saw</strong> {x.failureEvidence}</p>}{x.expected&&<p><strong>Should happen</strong> {x.expected}</p>}</li>)}</ul><h4>Also in the report</h4><p>{environment} · {versionLimitations} · {new Date(startedAt).toLocaleString()} to {new Date(completedAt).toLocaleString()}</p><p><strong>Needed</strong> {prerequisites.join(' · ')||'Nothing listed.'}</p><p>It says this is one person’s account. Trycove doesn’t check who you are, and an answer isn’t proof of a bug.</p><button className="button" type="button" disabled={busy||!!published} onClick={publish}>{busy?'Making the link…':'Make the report link'}</button></div>}
  {published&&<div className="handoff-published" role="status"><strong>Your report link is ready</strong><p>Send it to the builder. Anyone with the link can read the report.</p><a href={published}>{published}</a><button type="button" className="button secondary" onClick={()=>navigator.clipboard.writeText(published)}>Copy link</button>{exportUrl&&<a className="button secondary" href={exportUrl}>Download as a file</a>}</div>}
  {existingReports.map(r=><div className="handoff-published" key={r.id}><strong>Report from {new Date(r.createdAt).toLocaleDateString()}</strong>{r.revoked||revoked.includes(r.id)?<p>Link taken down</p>:<><p><a href={r.url}>{r.url}</a></p><button type="button" className="button secondary" onClick={()=>navigator.clipboard.writeText(r.url)}>Copy link</button><a className="button secondary" href={r.exportUrl}>Download as a file</a><button type="button" className="button secondary" disabled={busy} onClick={()=>revoke(r.id)}>Take the link down</button></>}</div>)}
  {error&&<p role="alert" className="handoff-error">{error}</p>}
 </section>
}
