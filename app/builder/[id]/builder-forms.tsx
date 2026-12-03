'use client';

import {useActionState,useState} from 'react';
import {saveDeclaration,respondToFeedback,type BuilderActionState} from './actions';

const initial:BuilderActionState={kind:'idle',message:''};

export function ProductNeedForm({projectId,previous}:{projectId:string;previous?:{id:string;kind:string;content:string;prerequisites:string}}) {
  const [kind,setKind]=useState(previous?.kind??'testing-need');
  const [content,setContent]=useState(previous?.content??'');
  const [needs,setNeeds]=useState(previous?.prerequisites??'');
  const [operation,setOperation]=useState<'published'|'withdrawn'>('published');
  const [result,action,pending]=useActionState(async(state:BuilderActionState,form:FormData)=>{
    try{return await saveDeclaration(state,form)}catch{return {kind:'error',message:'Trycove could not reach the server. Your changes are still here; check your connection and try again.'} as BuilderActionState}
  },initial);
  return <form action={action} className="card stack builder-data-form">
    <input type="hidden" name="projectId" value={projectId}/>
    {previous&&<input type="hidden" name="previousId" value={previous.id}/>}
    <input type="hidden" name="state" value={operation}/>
    {!previous&&<label>What do you want to share?
      <select name="kind" value={kind} onChange={event=>setKind(event.target.value)}>
        <option value="testing-need">A testing request</option><option value="product-need">A product need</option><option value="capability">A capability</option>
      </select>
    </label>}
    <label>{previous?'Update this item':'Describe it'}
      <textarea name="content" required maxLength={2000} value={content} onChange={event=>setContent(event.target.value)}/>
    </label>
    <label>What would help someone contribute? <span className="field-optional">Optional</span>
      <textarea name="prerequisites" maxLength={2000} value={needs} onChange={event=>setNeeds(event.target.value)}/>
    </label>
    {previous&&<label>Action
      <select value={operation} onChange={event=>setOperation(event.target.value as 'published'|'withdrawn')}>
        <option value="published">Save an updated version</option><option value="withdrawn">Withdraw this item</option>
      </select>
    </label>}
    <button className="button" disabled={pending}>{pending?'Saving…':previous?'Save update':'Share with Trycove'}</button>
    {pending&&<p role="status" aria-live="polite">Saving product details…</p>}
    {result.kind!=='idle'&&<p className={result.kind==='error'?'builder-form-error':'builder-form-success'} role={result.kind==='error'?'alert':'status'}>{result.message}</p>}
  </form>;
}

export function BuilderFeedbackReply({projectId,reportId}:{projectId:string;reportId:string}) {
  const [open,setOpen]=useState(false);
  const [note,setNote]=useState('');
  const [result,action,pending]=useActionState(async(state:BuilderActionState,form:FormData)=>{
    try{return await respondToFeedback(state,form)}catch{return {kind:'error',message:'Trycove could not reach the server. Your response is still here; check your connection and try again.'} as BuilderActionState}
  },initial);
  return <div className="builder-reply">
    {!open&&result.kind!=='success'&&<button type="button" className="button secondary" onClick={()=>setOpen(true)}>Reply to feedback</button>}
    {open&&result.kind!=='success'&&<form action={action} className="builder-reply-form">
      <input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="reportId" value={reportId}/>
      <label>Your response
        <textarea name="note" required maxLength={2000} value={note} onChange={event=>setNote(event.target.value)} placeholder="Acknowledge the feedback or explain what you plan to review."/>
      </label>
      <small>This is saved privately in your product workspace. It does not contact the tester.</small>
      <div className="builder-reply-actions"><button className="button" disabled={pending}>{pending?'Saving reply…':'Save reply'}</button>
        <button type="button" className="button secondary" disabled={pending} onClick={()=>setOpen(false)}>Cancel</button></div>
      {pending&&<p role="status" aria-live="polite">Saving your response…</p>}
      {result.kind==='error'&&<p className="builder-form-error" role="alert">{result.message}</p>}
    </form>}
    {result.kind==='success'&&<p className="builder-form-success" role="status">{result.message}</p>}
  </div>;
}
