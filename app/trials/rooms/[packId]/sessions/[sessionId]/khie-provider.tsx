'use client';

import {useEffect,useState} from 'react';
import {ClientPublicTestnet,SignerJsonRpcProviderSession} from '@ckb-ccc/core';
import {ServerSigner,type WalletResource} from './server-signer';

export function KhieTemporaryWalletProvider({packId,sessionId,resourceId,showRelay=false}:
  WalletResource&{showRelay?:boolean}) {
  const [endpoint,setEndpoint] = useState('');
  const [status,setStatus] = useState('Starting wallet provider…');
  const [copyStatus,setCopyStatus] = useState('');
  const configuredRelay = process.env.NEXT_PUBLIC_TRYCOVE_KHIE_RELAY_ADDRESS;
  const [relayInUse,setRelayInUse] = useState('');
  const [relayAttempt,retryRelay]=useState(0);
  const [relayUnavailable,setRelayUnavailable]=useState(false);

  useEffect(() => {
    let active = true;
    let dispose = async () => {};
    const updateStatus = (value:string) => {if (active) setStatus(value);};

    void import('../../../../../../lib/trials/khie-signer-session').then(async ({KhieSignerSession,DEFAULT_KHIE_RELAY_ADDRESS}) => {
      if (!active) return;
      const signer = new ServerSigner(new ClientPublicTestnet(),{packId,sessionId,resourceId});
      const provider = SignerJsonRpcProviderSession.open({
        getSigner:() => signer,
        connect:async () => {await signer.connect();return signer;},
        confirmRequest:async request => window.confirm(request.method === 'sign_transaction'
          ? 'Approve this transaction with the temporary Trycove wallet?' : 'Approve this wallet request?'),
        getSignerMetadata:() => ({name:'Trycove temporary wallet'}),
      });
      const session = KhieSignerSession.open({
        endpointUrl:window.location.href,
        handler:provider.value.handle,
        onEndpointChange:value => {if (active) setEndpoint(value);},
        onPaired:() => updateStatus('Wallet paired. Approve requests here when the application asks.'),
        onUnpaired:() => updateStatus('Wallet disconnected.'),
        onError:error => updateStatus(error.message),
      });
      dispose = async () => {
        try {await session.dispose();}
        finally {await provider.dispose();}
      };
      updateStatus('Connecting wallet provider relay…');
      for (const relay of new Set([DEFAULT_KHIE_RELAY_ADDRESS,configuredRelay].filter((value):value is string=>Boolean(value)))) {
        if(!active)return;
        if(await session.value.connectRelay(relay)){
          if(active)setRelayInUse(relay);
          updateStatus('Wallet provider ready. Pair it from the application.');
          return;
        }
      }
      if(active)setRelayUnavailable(true);
    }).catch(() => {
      updateStatus('Wallet provider unavailable.');
      if(active)setRelayUnavailable(true);
    });

    return () => {active = false;void dispose().catch(() => undefined);};
  },[packId,sessionId,resourceId,configuredRelay,relayAttempt]);

  return <section className="stack">
    <h3>Trycove temporary wallet</h3><p>{status}</p>
    {relayUnavailable&&<button type="button" className="button secondary" onClick={()=>{
      setEndpoint('');
      setRelayUnavailable(false);
      retryRelay(attempt=>attempt+1);
    }}>Retry wallet connection</button>}
    {endpoint && <details>
      <summary>Pair a compatible CKB application</summary>
      <p>Open the application’s Khie pairing flow and scan or paste this code.</p>
      {showRelay&&relayInUse&&<>
        <p>If the app asks for a relay, open its advanced Khie settings, paste this address, and connect before entering the pairing code.</p>
        <label>Khie relay address <textarea readOnly value={relayInUse} onFocus={event=>event.currentTarget.select()}/></label>
      </>}
      <button type="button" className="button secondary" onClick={async () => {
        try {await navigator.clipboard.writeText(endpoint);setCopyStatus('Pairing code copied.');}
        catch {setCopyStatus('Select the pairing code below to copy it.');}
      }}>Copy pairing code</button>
      {copyStatus&&<p role="status">{copyStatus}</p>}
      <textarea readOnly value={endpoint} aria-label="Khie pairing code" onFocus={event=>event.currentTarget.select()}/>
    </details>}
  </section>;
}
