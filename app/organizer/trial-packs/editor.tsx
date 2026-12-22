'use client';

import {useActionState, useRef, useState} from 'react';
import type {z} from 'zod';
import {DraftSchema} from '../../../lib/trials/room-definitions';
import {saveDraft, type DraftActionState} from './actions';

export type Draft = z.input<typeof DraftSchema>;
type Choice = {id: string; name: string; website?: string | null};
type Source = {id: number; productId: string; claim: string};
const blankTask = (id: string): Draft['tasks'][number] => ({id, title: '', instructions: '', observe: [], guide: []});
const lines = (value: string) => value.split('\n');
const nonempty = (items: string[]) => items.map(item => item.trim()).filter(Boolean);
const initialResult: DraftActionState = {kind:'idle',message:''};

function roomSlug(name: string) {
  const stem = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 61).replace(/-+$/g, '') || 'trial';
  return `${stem}-trial-${crypto.randomUUID().slice(0, 8)}`;
}

function httpsWebsite(value?: string | null) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function TrialPackEditor({initial, products, sources, editing, scopedProduct, builderContext, managementHref}: {
  initial: Draft; products: Choice[]; sources: Source[]; editing: boolean; scopedProduct?: string;
  builderContext: boolean; managementHref: string;
}) {
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState(0);
  const [importMessage, setImportMessage] = useState('');
  const [importing, setImporting] = useState(false);
  const [identifierEdited, setIdentifierEdited] = useState(editing || !!initial.id);
  const [declared, setDeclared] = useState(initial.request.kind === 'builder-declared' ? initial.request.text : '');
  const [sourceId, setSourceId] = useState(initial.request.kind === 'externally-sourced' ? initial.request.evidenceId : 0);
  const [sourced, setSourced] = useState(initial.request.kind === 'externally-sourced');
  const [result, submit, pending] = useActionState(saveDraft, initialResult);
  const formRef = useRef<HTMLFormElement>(null);
  const accessDetails = useRef<HTMLDetailsElement>(null);
  const sections = ['Set up the trial', 'Add testing steps', 'Review and publish'];
  const matchingSources = sources.filter(source => source.productId === draft.productId);
  const product = products.find(item => item.id === draft.productId);
  const payload = {...draft,
    prerequisites: nonempty(draft.prerequisites), safety: nonempty(draft.safety),
    request: sourced ? {kind:'externally-sourced' as const,evidenceId:sourceId} : {kind:'builder-declared' as const,text:declared},
    tasks: draft.tasks.map(task => ({...task,expected:task.expected?.trim()||undefined,observe:nonempty(task.observe),guide:nonempty(task.guide ?? [])})),
  };

  function next() {
    const section = formRef.current?.querySelector<HTMLElement>(`[data-step="${step}"]`);
    const fields = section?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select');
    for (const field of Array.from(fields ?? [])) if (!field.reportValidity()) return;
    setStep(current => Math.min(current + 1, 2));
  }

  async function importDraft(file: File | undefined) {
    if (!file) return;
    setImporting(true);
    setImportMessage('Reading the draft…');
    try {
      if (file.size > 150_000) throw new Error('This file is too large. Choose a file under 150 KB.');
      const parsed = DraftSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw new Error('This file is not a valid Trycove trial draft.');
      if (scopedProduct && parsed.data.productId !== scopedProduct) throw new Error('This draft belongs to a different product.');
      if (!products.some(item => item.id === parsed.data.productId)) throw new Error('This product is not available in this workspace.');
      setDraft(parsed.data);
      setIdentifierEdited(!!parsed.data.id);
      setSourced(parsed.data.request.kind === 'externally-sourced');
      setDeclared(parsed.data.request.kind === 'builder-declared' ? parsed.data.request.text : '');
      setSourceId(parsed.data.request.kind === 'externally-sourced' ? parsed.data.request.evidenceId : 0);
      if (parsed.data.preparedResource) accessDetails.current?.setAttribute('open', '');
      setStep(0);
      setImportMessage('Draft loaded. Review each step before saving. If its link name is already in use, change it before you save.');
    } catch (cause) {
      setImportMessage(cause instanceof Error ? cause.message : 'Could not read this draft. Choose another file and try again.');
    } finally {
      setImporting(false);
    }
  }

  function selectProduct(nextId: string) {
    const nextProduct = products.find(item => item.id === nextId);
    const previousProduct = products.find(item => item.id === draft.productId);
    setDraft(current => ({...current,
      productId: nextId,
      id: identifierEdited ? current.id : nextProduct ? roomSlug(nextProduct.name) : '',
      application: {...current.application,
        name: !current.application.name.trim() || current.application.name === previousProduct?.name
          ? nextProduct?.name ?? '' : current.application.name,
        url: !current.application.url || current.application.url === httpsWebsite(previousProduct?.website)
          ? httpsWebsite(nextProduct?.website) : current.application.url,
      },
    }));
    setSourceId(0);
  }

  function update<K extends keyof Draft>(field: K, value: Draft[K]) {
    setDraft(current => ({...current,[field]:value}));
  }

  function move(index: number, offset: number) {
    const tasks = [...draft.tasks];
    [tasks[index],tasks[index + offset]] = [tasks[index + offset],tasks[index]];
    update('tasks',tasks);
  }

  function addTask() {
    let number = 1;
    while (draft.tasks.some(task => task.id === `task-${number}`)) number++;
    update('tasks',[...draft.tasks,blankTask(`task-${number}`)]);
  }

  return <form ref={formRef} action={submit} className="trial-editor"
    onSubmit={event=>{if(step<2){event.preventDefault();event.stopPropagation()}}}
    onInvalid={event => { const section = (event.target as HTMLElement).closest<HTMLElement>('[data-step]'); if (section) setStep(Number(section.dataset.step)); }}>
    {editing && <header className="trial-editor-heading"><h2>Edit this trial</h2></header>}
    <input type="hidden" name="definition" value={JSON.stringify(payload)}/>
    <input type="hidden" name="mode" value={editing ? 'edit' : 'create'}/>
    <input type="hidden" name="workflow" value={builderContext ? 'builder' : 'organizer'}/>
    {builderContext && <input type="hidden" name="project" value={scopedProduct ?? draft.productId}/>}
    <nav className="editor-steps" aria-label="Trial creation steps">
      {sections.map((label,index)=><button type="button" key={label} aria-current={step===index?'step':undefined}
        aria-label={`Step ${index+1}: ${label}`} disabled={pending || index > step}
        onClick={()=>setStep(index)}><span>{index+1}</span><span>{label}</span></button>)}
    </nav>
    <p className="sr-only" aria-live="polite">Step {step+1} of {sections.length}: {sections[step]}</p>
    {result.kind === 'error' && <p className="trial-form-error" role="alert">{result.message}</p>}

    <section className="trial-step" data-step="0" hidden={step !== 0}>
      <h3>Trial details</h3>
      {scopedProduct ? null :
        <label>Product
          <select required value={draft.productId} onChange={event => selectProduct(event.target.value)}>
            <option value="">Choose a product</option>
            {products.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
      <label>What should testers try?
        <textarea required maxLength={2000} rows={3} value={draft.description} placeholder="Describe the product and the part of it you want people to explore."
          onChange={event=>update('description',event.target.value)}/>
      </label>
      <div className="trial-link-field">
        <label htmlFor="trial-room-id">Trial link name</label>
        <input id="trial-room-id" required readOnly={editing} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80}
          value={draft.id} onChange={event=>{setIdentifierEdited(true);update('id',event.target.value)}}/>
        <small>{editing ? 'Fixed, because testers may already have it.' : 'Part of the address you share. You can change it.'}</small>
      </div>
      <fieldset className="trial-request-fieldset">
        <legend>Testing request</legend>
        {builderContext ? <>
          {sourced ? <p className="trial-context">This imported draft keeps its public source and evidence. The source request is not presented as a builder-confirmed request.</p> :
            null}
        </> : <>
          <label>Where did this request come from?
            <select value={sourced?'external':'organizer'} onChange={event=>{
              const nextSourced = event.target.value === 'external';
              setSourced(nextSourced);
              if (!nextSourced && !declared) setDeclared('');
            }}>
              <option value="organizer">Entered by a Trycove organizer</option>
              <option value="external">Published in a public source</option>
            </select>
          </label>
          <small className="trial-helper">Organizer-entered requests are not shown as builder-confirmed. Choose a public source to preserve its original claim and evidence.</small>
        </>}
        {sourced ? <label>Public testing request
          <select required value={sourceId || ''} onChange={event=>setSourceId(Number(event.target.value))}>
            <option value="">{matchingSources.length ? 'Choose a saved request for this product' : 'No saved requests are available for this product'}</option>
            {matchingSources.map(source=><option key={source.id} value={source.id}>{source.claim}</option>)}
          </select>
        </label> : <label>{builderContext ? 'What would you like testers to help you learn?' : 'What should testers help learn?' }
          <textarea required maxLength={2000} rows={3} value={declared} placeholder="For example: Can people find the transaction details they need?"
            onChange={event=>setDeclared(event.target.value)}/>
        </label>}
      </fieldset>
      <fieldset className="trial-app-fields">
        <legend>Where testers will go</legend>
        <p>A public link to your app, a guest view or a demo.</p>
        {product && draft.application.name === product.name ? <details className="trial-app-name-override">
          <summary>Use a different app name</summary>
          <label>Application name
            <input required maxLength={200} value={draft.application.name} onChange={event=>update('application',{...draft.application,name:event.target.value})}/>
          </label>
        </details> : <label>Application name
          <input required maxLength={200} value={draft.application.name} onChange={event=>update('application',{...draft.application,name:event.target.value})}/>
        </label>}
        <label>Link to your app
          <input required type="url" maxLength={2048} placeholder="https://example.com" value={draft.application.url}
            onChange={event=>update('application',{...draft.application,url:event.target.value})}/>
          <small>Where testers start. Starts with https://.</small>
        </label>
        <div className="trial-two-fields">
          <label>Network or wallet
            <input required maxLength={200} placeholder="e.g. CKB Testnet or no wallet required" value={draft.application.network}
              onChange={event=>update('application',{...draft.application,network:event.target.value})}/>
          </label>
          <label>Which version
            <input required maxLength={200} placeholder="e.g. public demo, v1.2, or unknown" value={draft.application.version}
              onChange={event=>update('application',{...draft.application,version:event.target.value})}/>
          </label>
        </div>
      </fieldset>
    </section>

    <section className="trial-step" data-step="1" hidden={step !== 1}>
      <h3>Write the testing steps</h3>
      <p className="trial-step-intro">One clear step is enough for a first trial. Tell testers what to do and what would be useful to notice.</p>
      {draft.tasks.map((task,index)=><fieldset className="trial-task-fields" key={task.id}>
        <legend>Step {index+1}</legend>
        <label>Step name
          <input required maxLength={200} value={task.title} placeholder="e.g. Find a transaction" onChange={event=>update('tasks',draft.tasks.map(item=>item.id===task.id?{...item,title:event.target.value}:item))}/>
        </label>
        <label>What should a tester do?
          <textarea required rows={3} maxLength={2000} value={task.instructions} placeholder="Write short, direct instructions. A read-only task is fine."
            onChange={event=>update('tasks',draft.tasks.map(item=>item.id===task.id?{...item,instructions:event.target.value}:item))}/>
        </label>
        <label>What should happen? (optional)
          <textarea rows={2} maxLength={2000} value={task.expected??''} placeholder="Describe what should happen when this step works." onChange={event=>update('tasks',draft.tasks.map(item=>item.id===task.id?{...item,expected:event.target.value}:item))}/>
        </label>
        <label>What should they look out for?
          <textarea required rows={2} maxLength={2000} value={task.observe.join('\n')} placeholder={'Use one point per line, such as:\nWas the information easy to find?\nWas anything confusing?'}
            onChange={event=>update('tasks',draft.tasks.map(item=>item.id===task.id?{...item,observe:lines(event.target.value)}:item))}/>
        </label>
        {draft.preparedResource && <label>Optional in-app guide steps
          <textarea rows={3} value={(task.guide??[]).join('\n')} placeholder="One short instruction per line" onChange={event=>update('tasks',draft.tasks.map(item=>item.id===task.id?{...item,guide:lines(event.target.value)}:item))}/>
          <small>These steps appear in the integrated app. They do not record the tester’s outcomes.</small>
        </label>}
        {draft.tasks.length>1&&<div className="trial-task-actions">
          <button type="button" className="button secondary" disabled={pending||index===0} onClick={()=>move(index,-1)}>Move up</button>
          <button type="button" className="button secondary" disabled={pending||index===draft.tasks.length-1} onClick={()=>move(index,1)}>Move down</button>
          <button type="button" className="button secondary" disabled={pending||draft.tasks.length===1} onClick={()=>update('tasks',draft.tasks.filter(item=>item.id!==task.id))}>Remove step</button>
        </div>}
      </fieldset>)}
      <button type="button" className="button secondary" disabled={pending||draft.tasks.length>=12} onClick={addTask}>Add another step</button>
    </section>

    <section className="trial-step" data-step="2" hidden={step !== 2}>
      <h3>Review and publish</h3>
      <p className="trial-step-intro">Check what testers will see. Saving keeps it private. You publish it on the next screen.</p>
      <div className="trial-review-card">
        <div className="trial-review-title"><div><span>Product</span><strong>{product?.name || 'Choose a product'}</strong></div><button type="button" className="quiet" onClick={()=>setStep(0)}>Edit setup</button></div>
        <p>{draft.description || 'Add a short description of what testers will try.'}</p>
        <p><strong>{draft.application.name || product?.name || 'Application'}</strong> · {draft.application.network || 'Network not set'} · {draft.application.version || 'Version not set'}</p>
        {draft.application.url && <a className="quiet" href={draft.application.url} target="_blank" rel="noreferrer">Check the application link ↗</a>}
        <h4>Testing request</h4><p>{sourced ? matchingSources.find(item=>item.id===sourceId)?.claim || 'Choose the public request.' : declared || 'Add a sentence about what you want to learn.'}</p>
        {!builderContext && sourced && <small>Public source request. Product team participation has not been confirmed.</small>}
        {!builderContext && !sourced && <small>Entered by a Trycove organizer. The product team has not confirmed this request.</small>}
        <div className="trial-review-title"><h4>Steps testers will follow</h4><button type="button" className="quiet" onClick={()=>setStep(1)}>Edit steps</button></div>
        <ol>{draft.tasks.map((task,index)=><li key={task.id}><strong>{task.title || `Step ${index+1}`}</strong><p>{task.instructions || 'Add instructions for this step.'}</p>{nonempty(task.observe).length>0&&<ul>{nonempty(task.observe).map((point,i)=><li key={i}>{point}</li>)}</ul>}</li>)}</ol>
      </div>

      <details className="trial-review-details">
        <summary>What testers need, and safety</summary>
        <label>What testers need (optional)
          <small>List required setup, testnet funds, or other things people need before they start. One per line.</small>
          <textarea rows={3} value={draft.prerequisites.join('\n')} onChange={event=>update('prerequisites',lines(event.target.value))}/>
        </label>
        <label>Safety instructions
          <small>Tell testers what to avoid. Never ask for passwords, recovery phrases, or private keys.</small>
          <textarea required rows={3} value={draft.safety.join('\n')} onChange={event=>update('safety',lines(event.target.value))}/>
        </label>
      </details>

      <details>
        <summary>Devices, wallet and whether it’s up</summary>
        <label><input type="checkbox" checked={!!draft.readiness} onChange={event=>update('readiness',event.target.checked
          ? {devices:['desktop'],wallet:'none',availability:'available',pudge:false} : undefined)}/> Add readiness details</label>
        {draft.readiness&&<fieldset className="stack">
          <legend>Builder-reported readiness</legend>
          <label>Supported devices <select value={draft.readiness.devices.length===2?'both':draft.readiness.devices[0]}
            onChange={event=>update('readiness',{...draft.readiness!,devices:event.target.value==='both'?['desktop','mobile']:[event.target.value as 'desktop'|'mobile']})}>
            <option value="desktop">Desktop</option><option value="mobile">Mobile</option><option value="both">Desktop and mobile</option>
          </select></label>
          <label>Wallet requirement <select value={draft.readiness.wallet}
            onChange={event=>update('readiness',{...draft.readiness!,wallet:event.target.value as NonNullable<Draft['readiness']>['wallet']})}>
            <option value="none">No wallet</option><option value="browser-extension">Browser extension</option>
            <option value="mobile-wallet">Mobile wallet</option><option value="provider-identity">Managed test identity</option>
          </select></label>
          <label>Wallet name (optional) <input maxLength={100} value={draft.readiness.walletName??''}
            onChange={event=>update('readiness',{...draft.readiness!,walletName:event.target.value.trim()?event.target.value:undefined})}/></label>
          <label>Application availability <select value={draft.readiness.availability}
            onChange={event=>update('readiness',{...draft.readiness!,availability:event.target.value as NonNullable<Draft['readiness']>['availability']})}>
            <option value="available">Available</option><option value="intermittent">Intermittent</option><option value="unavailable">Unavailable</option>
          </select></label>
            <label><input type="checkbox" checked={draft.readiness.pudge}
              onChange={event=>update('readiness',{...draft.readiness!,pudge:event.target.checked,expectedTransfer:undefined,pudgePreparation:undefined})}/> Uses Pudge testnet</label>
            {draft.readiness.pudge&&<>
              <label><input type="checkbox" checked={!!draft.readiness.pudgePreparation}
                onChange={event=>update('readiness',{...draft.readiness!,pudgePreparation:event.target.checked
                  ? {spendCkb:0,reserveCkb:0,feeCkb:0}:undefined})}/> Add application funding guidance</label>
              {draft.readiness.pudgePreparation&&<fieldset className="stack"><legend>Estimated CKB per tester</legend>
                <small>Include any capacity the app locks or requires the wallet to retain. Use whole CKB estimates.</small>
                {([['spendCkb','Transaction amount'],['reserveCkb','Capacity to retain'],['feeCkb','Fee allowance']] as const).map(([key,label])=><label key={key}>{label}
                  <input type="number" min={0} max={100000} step={1} required value={draft.readiness!.pudgePreparation![key]}
                    onChange={event=>update('readiness',{...draft.readiness!,pudgePreparation:{...draft.readiness!.pudgePreparation!,[key]:Number(event.target.value)}})}/>
                </label>)}
                <label>Wallet preparation instructions (optional)<textarea maxLength={1000} value={draft.readiness.pudgePreparation.instructions??''}
                  onChange={event=>update('readiness',{...draft.readiness!,pudgePreparation:{...draft.readiness!.pudgePreparation!,instructions:event.target.value.trim()?event.target.value:undefined}})}/></label>
              </fieldset>}
            </>}
          {draft.readiness.pudge&&<label><input type="checkbox" checked={!!draft.readiness.expectedTransfer}
            onChange={event=>update('readiness',{...draft.readiness!,expectedTransfer:event.target.checked?{address:'',shannons:''}:undefined})}/> Verify an expected CKB output</label>}
          {draft.readiness.expectedTransfer&&<>
            <label>Expected Pudge recipient <input required value={draft.readiness.expectedTransfer.address}
              onChange={event=>update('readiness',{...draft.readiness!,expectedTransfer:{...draft.readiness!.expectedTransfer!,address:event.target.value.trim()}})}/></label>
            <label>Expected amount (shannons) <input required inputMode="numeric" value={draft.readiness.expectedTransfer.shannons}
              onChange={event=>update('readiness',{...draft.readiness!,expectedTransfer:{...draft.readiness!.expectedTransfer!,shannons:event.target.value.trim()}})}/></label>
          </>}
        </fieldset>}
      </details>

      <details ref={accessDetails} className="trial-advanced-access">
        <summary>Advanced: hand out test access (optional)</summary>
        <p>Most trials use the public app directly. Use managed access only when a tester needs a time-limited environment or identity. Keep credentials with the provider.</p>
        <label className="trial-check"><input type="checkbox" checked={!!draft.preparedResource} onChange={event=>update('preparedResource',event.target.checked?{description:'',allocationMinutes:60}:undefined)}/> Offer managed test access</label>
        {draft.preparedResource && <fieldset className="trial-access-fields">
          <legend>Managed test access</legend>
          <label>What access will testers receive?
            <input required value={draft.preparedResource.description} onChange={event=>update('preparedResource',{...draft.preparedResource!,description:event.target.value})}/>
          </label>
          <label>Application receiver ID (operator setup)
            <input pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={draft.preparedResource.applicationId??''} onChange={event=>update('preparedResource',{...draft.preparedResource!,applicationId:event.target.value||undefined})}/>
          </label>
          <label className="trial-check"><input type="checkbox" checked={draft.preparedResource.assignOnStart===true}
            onChange={event=>update('preparedResource',{...draft.preparedResource!,assignOnStart:event.target.checked||undefined})}/> Assign prepared access when a tester starts</label>
          <label className="trial-check"><input type="checkbox" checked={draft.preparedResource.walletOnly===true}
            onChange={event=>update('preparedResource',{...draft.preparedResource!,walletOnly:event.target.checked||undefined,applicationId:event.target.checked?undefined:draft.preparedResource!.applicationId})}/> Open a Khie-compatible app with a prepared Pudge wallet</label>
          <label>Access button text (optional)
            <input value={draft.preparedResource.claimLabel??''} onChange={event=>update('preparedResource',{...draft.preparedResource!,claimLabel:event.target.value||undefined})}/>
          </label>
          <label>Open app button text (optional)
            <input value={draft.preparedResource.launchLabel??''} onChange={event=>update('preparedResource',{...draft.preparedResource!,launchLabel:event.target.value||undefined})}/>
          </label>
          <label>Time limit (minutes)
            <input type="number" min={1} max={10080} required value={draft.preparedResource.allocationMinutes} onChange={event=>update('preparedResource',{...draft.preparedResource!,allocationMinutes:Number(event.target.value)})}/>
          </label>
        </fieldset>}
      </details>
    </section>

    <div className="trial-editor-footer">
      <div className="trial-editor-nav">
        {step>0 && <button type="button" className="button secondary" disabled={pending} onClick={()=>setStep(step-1)}>Back</button>}
        {step<2&&<button key="continue" type="button" className="button" onClick={event=>{event.preventDefault();next()}}>Continue</button>}
        {step===2&&<button key="save" type="submit" className="button" disabled={pending||importing}>{pending?'Saving draft…':'Save draft and review'}</button>}
      </div>
      {pending && <span role="status" aria-live="polite">Saving your trial draft…</span>}
    </div>

    {!editing && <details className="trial-import">
      <summary>Import a prepared trial draft (advanced)</summary>
      <p>Load an existing Trycove JSON draft, then review it before saving. Imported drafts do not replace an existing trial with the same link name.</p>
      <label>Choose a JSON draft
        <input type="file" accept="application/json,.json" disabled={importing||pending} onChange={event=>{void importDraft(event.target.files?.[0]);event.target.value=''}}/>
      </label>
      {importing && <p role="status">{importMessage}</p>}
      {!importing && importMessage && <p role="status">{importMessage}</p>}
    </details>}
    {result.kind==='error' && <p className="trial-form-recovery">You can retry this save, or <a href={managementHref}>return to your trials</a>. The information above is still in this form.</p>}
  </form>;
}
