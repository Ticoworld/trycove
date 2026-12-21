'use client';

import {useEffect, useRef, useState} from 'react';

export function KhieControl() {
  const owner = useRef<{dispose: () => Promise<void>} | null>(null);
  const [endpoint, setEndpoint] = useState('');
  const [status, setStatus] = useState('Starting the Khie provider…');
  const [pairEndpoint, setPairEndpoint] = useState('');
  const sessionRef = useRef<any>(null);

  useEffect(() => {
    let active = true;
    void import('../../lib/trials/khie-signer-session').then(async ({KhieSignerSession, DEFAULT_KHIE_RELAY_ADDRESS}) => {
      if (!active) return;
      const relay = new URLSearchParams(window.location.search).get('relay') || DEFAULT_KHIE_RELAY_ADDRESS;
      const session = KhieSignerSession.open({
        endpointUrl: window.location.href,
        handler: payload => ({jsonrpc: '2.0', id: payload.id, result: payload.method === 'get_accounts' ? [] : null}),
        onEndpointChange: setEndpoint,
        onPaired: () => setStatus('CCC paired with this HTTPS provider.'),
        onUnpaired: () => setStatus('CCC disconnected.'),
        onRelayConnectionChange: connected => setStatus(connected ? 'Relay connected. Publishing the Khie endpoint…' : 'Relay disconnected.'),
      onError: error => setStatus(`Khie error: ${error.message}`),
      });
      owner.current = session as unknown as {dispose: () => Promise<void>};
      sessionRef.current = session;
      setStatus('Connecting to the CCC relay…');
      const connected = await Promise.race([
        (session as unknown as {value: {connectRelay: (address: string) => Promise<boolean>}}).value.connectRelay(relay),
        new Promise<boolean>((_, reject) => setTimeout(() => reject(new Error('Khie relay control timed out before reservation.')), 20_000)),
      ]);
      if (active && connected) setStatus('Provider ready. Open the official CCC app and connect with Khie.');
    }).catch(error => setStatus(`Khie startup failed: ${error instanceof Error ? error.message : 'unknown error'}`));
    return () => { active = false; void owner.current?.dispose(); };
  }, []);

  return <section className="stack" aria-labelledby="khie-title">
    <p className="eyebrow">Controlled bridge check</p>
    <h1 id="khie-title">Trycove Khie provider</h1>
    <p>{status}</p>
    <label>Pairing endpoint<textarea readOnly value={endpoint} aria-label="Khie pairing endpoint" /></label>
    <p>In the official CCC application, mount Wallet Khie and choose Connect wallet. For the reverse direction, paste the CCC connector code below and pair.</p>
    <label>CCC connector pairing endpoint<textarea value={pairEndpoint} onChange={event => setPairEndpoint(event.target.value)} aria-label="CCC connector pairing endpoint" /></label>
    <button className="button" type="button" disabled={!pairEndpoint.trim()} onClick={() => void (async () => {
      setStatus('Pairing with the CCC connector…');
      const paired = await sessionRef.current?.value?.pair(pairEndpoint.trim());
      setStatus(paired ? 'CCC paired with this HTTPS provider.' : 'CCC pairing failed.');
    })()}>Pair CCC connector</button>
  </section>;
}
