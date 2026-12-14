'use client';

import {useActionState, useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import type {z} from 'zod';
import {DraftSchema} from '../../../lib/trials/room-definitions';
import {saveDraft, type DraftActionState} from './actions';
import {TrialPreview} from './trial-preview';

export type Draft = z.input<typeof DraftSchema>;
type Choice = {id: string; name: string; website?: string | null};
type Source = {id: number; productId: string; claim: string};
const blankTask = (id: string): Draft['tasks'][number] => ({id, title: '', instructions: '', observe: [], guide: []});
const lines = (value: string) => value.split('\n');
const nonempty = (items: string[]) => items.map(item => item.trim()).filter(Boolean);
const initialResult: DraftActionState = {kind: 'idle', message: ''};

const sections = [
  ['basics', 'The trial'],
  ['destination', 'Where testers go'],
  ['prep', 'Before they start'],
  ['steps', 'The steps'],
  ['safety', 'Staying safe'],
  ['access', 'Managed access'],
] as const;

function roomSlug(name: string) {
  const stem = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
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

export function TrialPackEditor({initial, products, sources, editing, scopedProduct, builderContext, verifiedWorkspace, managementHref, closeHref}: {
  initial: Draft; products: Choice[]; sources: Source[]; editing: boolean; scopedProduct?: string;
  builderContext: boolean; verifiedWorkspace: boolean; managementHref: string; closeHref: string;
}) {
  const [draft, setDraft] = useState(initial);
  const [importMessage, setImportMessage] = useState('');
  const [importing, setImporting] = useState(false);
  const [identifierEdited, setIdentifierEdited] = useState(editing || !!initial.id);
  const [declared, setDeclared] = useState(initial.request.kind === 'builder-declared' ? initial.request.text : '');
  const [sourceId, setSourceId] = useState(initial.request.kind === 'externally-sourced' ? initial.request.evidenceId : 0);
  const [sourced, setSourced] = useState(initial.request.kind === 'externally-sourced');
  const [active, setActive] = useState<string>('basics');
  const [dirty, setDirty] = useState(false);
  const [result, submit, pending] = useActionState(async (previous: DraftActionState, form: FormData) => {
    try {
      return await saveDraft(previous, form);
    } catch {
      return {kind: 'error', message: 'Trycove could not reach the server. Your entries are still here; check your connection and try again.'} as DraftActionState;
    }
  }, initialResult);
  const router = useRouter();
  const matchingSources = sources.filter(source => source.productId === draft.productId);
  const product = products.find(item => item.id === draft.productId);
  const payload = {...draft, title: draft.title?.trim() || undefined,
    prerequisites: nonempty(draft.prerequisites), safety: nonempty(draft.safety),
    request: sourced ? {kind: 'externally-sourced' as const, evidenceId: sourceId} : {kind: 'builder-declared' as const, text: declared},
    tasks: draft.tasks.map(task => ({...task, expectedOutcome: task.expectedOutcome?.trim() || undefined, observe: nonempty(task.observe), guide: nonempty(task.guide ?? [])})),
  };

  useEffect(() => {
    if (result.kind === 'success' && result.href) { setDirty(false); router.push(result.href); }
  }, [result, router]);

  // Warn only when real edits would be lost.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // Keep the section index in step with scrolling.
  useEffect(() => {
    const nodes = sections.map(([id]) => document.getElementById('tw-' + id)).filter(Boolean) as HTMLElement[];
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActive(visible.target.id.replace('tw-', ''));
    }, {rootMargin: '-20% 0px -65% 0px'});
    nodes.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, []);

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
      setDirty(true);
      setImportMessage('Draft loaded. Read it through before saving. If its link name is already taken, change it first.');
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
    setDirty(true);
    setDraft(current => ({...current, [field]: value}));
  }
  const updateTask = (id: string, patch: Partial<Draft['tasks'][number]>) =>
    update('tasks', draft.tasks.map(item => item.id === id ? {...item, ...patch} : item));
  function move(index: number, offset: number) {
    const tasks = [...draft.tasks];
    [tasks[index], tasks[index + offset]] = [tasks[index + offset], tasks[index]];
    update('tasks', tasks);
  }
  function addTask() {
    let number = 1;
    while (draft.tasks.some(task => task.id === `task-${number}`)) number++;
    const id = `task-${number}`;
    update('tasks', [...draft.tasks, blankTask(id)]);
    requestAnimationFrame(() => document.getElementById('title-' + id)?.focus());
  }

  const requestNote = sourced ? 'Public source request. Product team participation has not been confirmed.'
    : builderContext ? (verifiedWorkspace ? 'Entered through the product workspace.' : 'Entered while ownership verification is pending.') : 'Entered by a Trycove organizer. The product team has not confirmed this request.';
  const requestText = sourced ? matchingSources.find(item => item.id === sourceId)?.claim ?? '' : declared;

  return <form action={submit} className="tw-editor">
    <input type="hidden" name="definition" value={JSON.stringify(payload)}/>
    <input type="hidden" name="mode" value={editing ? 'edit' : 'create'}/>
    <input type="hidden" name="workflow" value={builderContext ? 'builder' : 'organizer'}/>
    {builderContext && <input type="hidden" name="project" value={scopedProduct ?? draft.productId}/>}

    <nav className="tw-index" aria-label="Sections of this trial">
      <ol>{sections.map(([id, label]) =>
        <li key={id}><a href={'#tw-' + id} aria-current={active === id ? 'location' : undefined}>{label}</a></li>)}</ol>
      {!editing && <label className="tw-import">Start from a saved draft file
        <input type="file" accept="application/json,.json" disabled={importing || pending}
          onChange={event => {void importDraft(event.target.files?.[0]); event.target.value = '';}}/>
        {importMessage && <small role="status">{importMessage}</small>}
      </label>}
    </nav>

    <div className="tw-fields">
      {result.kind === 'error' && <p className="tw-error" role="alert">{result.message}</p>}

      <section id="tw-basics" className="tw-section">
        <header><h2>The trial</h2></header>
        {scopedProduct ? <div className="tw-fixed"><span>Product</span><strong>{product?.name ?? 'Selected product'}</strong></div> :
          <label className="tw-field">Product
            <select required value={draft.productId} onChange={event => selectProduct(event.target.value)}>
              <option value="">Choose a product</option>
              {products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
        <label className="tw-field">Trial title
          <input required maxLength={80} value={draft.title ?? ''} onChange={event => update('title', event.target.value)}/>
        </label>
        <label className="tw-field">What are testers trying?
          <textarea required maxLength={2000} rows={3} value={draft.description}
            placeholder="Send and receive a test payment between two wallets"
            onChange={event => update('description', event.target.value)}/>
          <span className={'tw-count' + (draft.description.length > 1800 ? ' warn' : '')}>{draft.description.length}/2000</span>
        </label>

        <fieldset className="tw-fieldset">
          <legend>Why are we testing this?</legend>
          {builderContext ? (sourced
            ? <p className="tw-note">Imported draft. Its public source is kept.</p>
            : <p className="tw-note">{verifiedWorkspace ? 'Recorded as a product workspace request.' : 'Ownership verification is pending.'}</p>)
            : <div className="tw-choice" role="radiogroup" aria-label="Where did this request come from?">
              <label><input type="radio" name="origin" checked={!sourced} onChange={() => setSourced(false)}/><span><strong>An organizer’s request</strong><small>Not shown as builder-confirmed.</small></span></label>
              <label><input type="radio" name="origin" checked={sourced} onChange={() => setSourced(true)}/><span><strong>A public source</strong><small>Keeps the original claim and link.</small></span></label>
            </div>}
          {sourced ? <label className="tw-field">Public testing request
            <select required value={sourceId || ''} onChange={event => setSourceId(Number(event.target.value))}>
              <option value="">{matchingSources.length ? 'Choose a saved request for this product' : 'No saved requests exist for this product'}</option>
              {matchingSources.map(source => <option key={source.id} value={source.id}>{source.claim}</option>)}
            </select>
          </label> : <label className="tw-field">{builderContext ? 'What would you like testers to help you learn?' : 'What should testers help learn?'}
            <textarea required maxLength={2000} rows={2} value={declared} placeholder="Can people find the transaction details they need?"
              onChange={event => {setDeclared(event.target.value); setDirty(true);}}/>
          </label>}
        </fieldset>

        <div className="tw-field tw-linkname">
          <label htmlFor="trial-room-id">Link name</label>
          <input id="trial-room-id" required readOnly={editing} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80}
            value={draft.id} onChange={event => {setIdentifierEdited(true); update('id', event.target.value);}}/>
          <span className="tw-hint">{editing ? 'Fixed once published.' : 'Suggested. Editable.'}</span>
        </div>
      </section>

      <section id="tw-destination" className="tw-section">
        <header><h2>Where testers go</h2></header>
        <div className="tw-row">
          <label className="tw-field">App name
            <input required maxLength={200} value={draft.application.name} onChange={event => update('application', {...draft.application, name: event.target.value})}/>
          </label>
          <label className="tw-field">App link
            <input required type="url" maxLength={2048} placeholder="https://example.com" value={draft.application.url}
              onChange={event => update('application', {...draft.application, url: event.target.value})}/>
            
          </label>
        </div>
        <div className="tw-row">
          <label className="tw-field">Network
            <input required maxLength={200} placeholder="CKB Testnet, or no wallet needed" value={draft.application.network}
              onChange={event => update('application', {...draft.application, network: event.target.value})}/>
          </label>
          <label className="tw-field">Version or limits
            <input required maxLength={200} placeholder="Public demo, v1.2, or unknown" value={draft.application.version}
              onChange={event => update('application', {...draft.application, version: event.target.value})}/>
          </label>
        </div>
      </section>

      <section id="tw-prep" className="tw-section">
        <header><h2>Before they start</h2></header>
        <label className="tw-field">Prerequisites <span className="tw-optional">one per line</span>
          <textarea rows={3} value={draft.prerequisites.join('\n')} placeholder={'A CKB testnet wallet\nAbout 500 testnet CKB from the faucet'}
            onChange={event => update('prerequisites', lines(event.target.value))}/>
        </label>
      </section>

      <section id="tw-steps" className="tw-section">
        <header><h2>The steps</h2></header>
        <ol className="tw-steps">
          {draft.tasks.map((task, index) => <li key={task.id} className="tw-step">
            <div className="tw-step-head">
              <span className="tw-step-no" aria-hidden="true">{index + 1}</span>
              <input id={'title-' + task.id} aria-label={`Step ${index + 1} name`} required maxLength={200} value={task.title}
                placeholder="Name this step, e.g. Find a transaction" onChange={event => updateTask(task.id, {title: event.target.value})}/>
              <div className="tw-step-tools" role="group" aria-label={`Step ${index + 1} actions`}>
                <button type="button" aria-label={`Move step ${index + 1} up`} disabled={pending || index === 0} onClick={() => move(index, -1)}>↑</button>
                <button type="button" aria-label={`Move step ${index + 1} down`} disabled={pending || index === draft.tasks.length - 1} onClick={() => move(index, 1)}>↓</button>
                <button type="button" aria-label={`Remove step ${index + 1}`} disabled={pending || draft.tasks.length === 1}
                  onClick={() => update('tasks', draft.tasks.filter(item => item.id !== task.id))}>Remove</button>
              </div>
            </div>
            <div className="tw-row">
              <label className="tw-field">What to do
                <textarea required rows={4} maxLength={2000} value={task.instructions} placeholder="Short, direct instructions. Read-only steps are fine."
                  onChange={event => updateTask(task.id, {instructions: event.target.value})}/>
              </label>
              <label className="tw-field">Expected outcome
                <textarea rows={4} maxLength={2000} value={task.expectedOutcome ?? ''} placeholder="What should happen?" onChange={event => updateTask(task.id, {expectedOutcome: event.target.value})}/>
              </label>
              <label className="tw-field">Report back <span className="tw-optional">one per line</span>
                <textarea required rows={4} maxLength={2000} value={task.observe.join('\n')} placeholder={'Was it easy to find?\nAnything confusing or broken?'}
                  onChange={event => updateTask(task.id, {observe: lines(event.target.value)})}/>
              </label>
            </div>
            {draft.preparedResource && <label className="tw-field">Guide steps inside the app <span className="tw-optional">one per line</span>
              <textarea rows={3} value={(task.guide ?? []).join('\n')} onChange={event => updateTask(task.id, {guide: lines(event.target.value)})}/>
              
            </label>}
          </li>)}
        </ol>
        <button type="button" className="tw-add" disabled={pending || draft.tasks.length >= 12} onClick={addTask}>+ Add a step</button>
      </section>

      <section id="tw-safety" className="tw-section">
        <header><h2>Staying safe</h2><p>Shown before testers begin.</p></header>
        <label className="tw-field">Safety notes <span className="tw-optional">one per line</span>
          <textarea required rows={3} value={draft.safety.join('\n')} onChange={event => update('safety', lines(event.target.value))}/>
        </label>
      </section>

      <section id="tw-access" className="tw-section">
        <header><h2>Managed access</h2><p>Only if testers need a time-limited identity.</p></header>
        <label className="tw-switch"><input type="checkbox" checked={!!draft.preparedResource}
          onChange={event => update('preparedResource', event.target.checked ? {description: '', allocationMinutes: 60} : undefined)}/>
          <span aria-hidden="true"/> Offer managed access</label>
        {draft.preparedResource && <div className="tw-access">
          <label className="tw-field">What will testers receive?
            <input required value={draft.preparedResource.description} onChange={event => update('preparedResource', {...draft.preparedResource!, description: event.target.value})}/>
          </label>
          <div className="tw-row">
            <label className="tw-field">Time limit (minutes)
              <input type="number" min={1} max={10080} required value={draft.preparedResource.allocationMinutes}
                onChange={event => update('preparedResource', {...draft.preparedResource!, allocationMinutes: Number(event.target.value)})}/>
            </label>
            <label className="tw-field">Receiver ID <span className="tw-optional">operator setup</span>
              <input pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={draft.preparedResource.applicationId ?? ''}
                onChange={event => update('preparedResource', {...draft.preparedResource!, applicationId: event.target.value || undefined})}/>
            </label>
          </div>
          <div className="tw-row">
            <label className="tw-field">Access button text <span className="tw-optional">optional</span>
              <input value={draft.preparedResource.claimLabel ?? ''} onChange={event => update('preparedResource', {...draft.preparedResource!, claimLabel: event.target.value || undefined})}/>
            </label>
            <label className="tw-field">Open-app button text <span className="tw-optional">optional</span>
              <input value={draft.preparedResource.launchLabel ?? ''} onChange={event => update('preparedResource', {...draft.preparedResource!, launchLabel: event.target.value || undefined})}/>
            </label>
          </div>
        </div>}
      </section>

      <div className="tw-bar">
        <span className="tw-bar-status" role="status" aria-live="polite">
          {pending ? 'Saving your draft…' : result.kind === 'success' ? result.message : dirty ? 'Unsaved changes' : editing ? 'No changes yet' : 'Not saved yet'}
        </span>
        <Link className="tw-btn tw-btn-quiet" href={closeHref} onClick={event => {
          if (dirty && !window.confirm('Leave without saving? Your changes will be lost.')) event.preventDefault();
        }}>{editing ? 'Cancel' : 'Discard'}</Link>
        <button type="submit" className="tw-btn tw-btn-primary" disabled={pending || importing}>{pending ? 'Saving…' : editing ? 'Save changes' : 'Save draft'}</button>
      </div>
      {result.kind === 'error' && <p className="tw-recovery">Your entries are still here. Retry, or <a href={managementHref}>return to your trials</a>.</p>}
    </div>

    <aside className="tw-aside" aria-label="Live preview">
      <TrialPreview label="Live preview · what testers will see" model={{
        product: product?.name ?? '', title: draft.title, summary: draft.description,
        app: draft.application,
        request: requestText ? {text: requestText, note: requestNote} : undefined,
        prerequisites: draft.prerequisites, safety: draft.safety, tasks: draft.tasks,
        access: draft.preparedResource?.description || undefined,
      }}/>
    </aside>
  </form>;
}
