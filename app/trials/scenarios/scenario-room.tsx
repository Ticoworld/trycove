'use client';

import {useEffect, useState} from 'react';
import type {ScenarioState} from '../../../lib/trials/scenario-preview';
import styles from './scenario.module.css';

const status: Record<ScenarioState['phase'], string> = {
  idle: 'Ready to prepare',
  preparing: 'Preparing network, identities and delegate balance…',
  'baseline-ready': 'Delegate funded',
  'running-baseline': 'Checking the baseline payment…',
  'baseline-verified': 'Baseline rejection verified',
  resetting: 'Resetting and preparing a fresh network…',
  'replay-ready': 'Corrected payment ready',
  'running-replay': 'Confirming and verifying the payment…',
  complete: 'Replay verified',
  failed: 'The private workspace could not finish',
  'fiber-preparing': 'Starting CKB and two Fiber nodes…',
  'fiber-ready': 'Fiber channel funded and ready',
  'fiber-paying': 'Verifying Fiber settlement…',
  'fiber-complete': 'Fiber payment verified',
};
const endpoint = '/api/scenario-preview';

export function ScenarioRoom() {
  const [state, setState] = useState<ScenarioState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refreshable = state?.phase !== 'complete' && state?.phase !== 'fiber-complete' && state?.phase !== 'failed';
  useEffect(() => {
    if (!refreshable || busy) return;
    let live = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch(endpoint, {cache: 'no-store', signal: controller.signal});
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (live) setState(data);
      } catch {
        if (live) setError('Could not refresh the workspace. Check the worker and reload.');
      } finally {
        if (live) timer = setTimeout(refresh, 1200);
      }
    }
    void refresh();
    return () => {live = false; controller.abort(); clearTimeout(timer);};
  }, [refreshable, busy]);

  async function act(action: 'prepare' | 'prepare-fiber' | 'pay' | 'reset') {
    setBusy(true); setError('');
    try {
      const response = await fetch(`${endpoint}?action=${action}`, {method: 'POST'});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setState(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The action failed.');
    } finally {setBusy(false);}
  }

  const phase = state?.phase;
  const newWorkspace = phase === 'idle' || phase === 'failed' || phase === 'complete' || phase === 'fiber-complete';
  const action = newWorkspace ? {name: 'Prepare scenario', key: 'prepare'} as const :
    phase === 'baseline-ready' ? {name: 'Send baseline payment', key: 'pay'} as const :
    phase === 'replay-ready' ? {name: 'Send corrected payment', key: 'pay'} as const :
    phase === 'baseline-verified' ? {name: 'Reset and prepare replay', key: 'reset'} as const :
    phase === 'fiber-ready' ? {name: 'Pay 1 CKB invoice', key: 'pay'} as const : null;
  return <div className={styles.workspace}>
    <section className={styles.panel} aria-label="Workspace">
      <h2 aria-live="polite">{phase ? status[phase] : 'Checking workspace…'}</h2>
      {state?.environment && <dl className={styles.values}>
        <div><dt>Delegate balance</dt><dd>{state.environment.availableShannons === '12300000000' ? '123 CKB' : state.environment.availableShannons + ' shannons'}</dd></div>
        <div><dt>Delegate lock</dt><dd><code>{state.environment.delegateLock}</code></dd></div>
        <div><dt>Funding transaction</dt><dd><code>{state.environment.fundingHash}</code></dd></div>
        <div><dt>Genesis</dt><dd><code>{state.environment.genesis}</code></dd></div>
      </dl>}
      {error && <p role="alert">{error}</p>}
      {action && <button type="button" disabled={busy} onClick={() => void act(action.key)}>{action.name}</button>}
      {newWorkspace && state?.fiberAvailable && <button type="button" disabled={busy} onClick={() => void act('prepare-fiber')}>Prepare Fiber workspace</button>}
    </section>
    {state?.fiber && <section className={styles.panel} aria-label="Fiber evidence">
      <h2>Fiber evidence</h2>
      <dl className={styles.values}>
        <div><dt>Channel</dt><dd><code>{state.fiber.channelId}</code></dd></div>
        <div><dt>Committed funding transaction</dt><dd><code>{state.fiber.fundingHash}</code></dd></div>
        {state.fiber.paymentHash && <div><dt>Settled payment</dt><dd><code>{state.fiber.paymentHash}</code></dd></div>}
      </dl>
      {phase === 'fiber-complete' && <><p>The sender reported Success, the receiver recorded Paid and both channel balances changed by 1 CKB.</p>
        <a className="button secondary" href={`${endpoint}?download=1`}>Download Fiber evidence</a></>}
    </section>}
    {(state?.baseline || state?.replay) && <section className={styles.panel} aria-label="Verification results">
      <h2>Verification results</h2>
      {state.baseline && <div>
        <h3>Baseline</h3><p>CKB rejected the payment. The delegate’s funding cell remained live.</p>
        <p className={styles.detail}>{state.baseline.reason}</p>
      </div>}
      {state.replay && <div>
        <h3>Corrected replay</h3>
        <p>{BigInt(state.replay.paid) / 100_000_000n === 61n ? '61 CKB' : state.replay.paid + ' shannons'} committed to the expected recipient on a fresh genesis.</p>
        <dl className={styles.values}>
          <div><dt>Payment transaction</dt><dd><code>{state.replay.paymentHash}</code></dd></div>
          <div><dt>Genesis</dt><dd><code>{state.replay.genesis}</code></dd></div>
          <div><dt>Comparison SHA-256</dt><dd><code>{state.sha256}</code></dd></div>
        </dl>
        <a className="button secondary" href={`${endpoint}?download=1`}>Download comparison and receipt digests</a>
      </div>}
    </section>}
  </div>;
}
