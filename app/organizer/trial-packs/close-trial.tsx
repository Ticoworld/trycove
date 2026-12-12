'use client';
import {useState} from 'react';
import {changeState} from './actions';
import {PendingButton} from './pending-button';

export function CloseTrial({id, version, project, workflow}: {id: string; version: number; project: string; workflow: string}) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="tw-link-danger" onClick={() => setOpen(true)}>Close this trial…</button>;
  return <form action={changeState} className="tw-confirm" role="alertdialog" aria-label="Confirm closing this trial">
    <input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={version}/>
    <input type="hidden" name="project" value={project}/><input type="hidden" name="workflow" value={workflow}/><input type="hidden" name="state" value="closed"/>
    <strong>Close for good?</strong>
    <p>It can’t be reopened. Results stay.</p>
    <div><PendingButton label="Yes, close it" pendingLabel="Closing…" secondary/>
      <button type="button" className="tw-btn tw-btn-quiet" onClick={() => setOpen(false)}>Keep it open</button></div>
  </form>;
}
