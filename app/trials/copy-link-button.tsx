'use client';

import {useState} from 'react';

export function CopyLinkButton({href,label='Copy link'}:{href:string;label?:string}) {
  const [state,setState]=useState<'idle'|'copied'|'error'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(href,window.location.origin).href);
      setState('copied');
    } catch {
      setState('error');
    }
  }
  return <span className="copy-link-control">
    <button type="button" className="button secondary" onClick={copy}>{state==='copied'?'Copied':label}</button>
    <span role={state==='error'?'alert':'status'} aria-live="polite" className="copy-link-message">
      {state==='copied'?'Tester link copied.':state==='error'?'Copy is unavailable here. Open the tester link and copy it from the address bar.':''}
    </span>
  </span>;
}
