'use client';

import {useEffect,useState} from 'react';
import {Address,ClientPublicTestnet,Signer,SignerCkbPublicKey,SignerJsonRpcProviderSession,SignerSignType,SignerType,Transaction,type BytesLike,type TransactionLike} from '@ckb-ccc/core';

type WalletResource = {packId:string;sessionId:string;resourceId:string};

class ServerSigner extends Signer {
  constructor(client:ClientPublicTestnet,private readonly resource:WalletResource) {
    super(client);
  }

  get type() {return SignerType.CKB}
  get signType() {return SignerSignType.CkbSecp256k1}
  private get endpoint() {
    return '/trials/rooms/'+encodeURIComponent(this.resource.packId)+'/sessions/'+encodeURIComponent(this.resource.sessionId)+'/wallet';
  }
  async connect() {await this.walletIdentity()}
  async isConnected() {return true}
  async getInternalAddress() {return (await this.walletIdentity()).address}
  async getIdentity() {return (await this.walletIdentity()).publicKey}
  async getAddressObjs() {return [await Address.fromString(await this.getInternalAddress(),this.client)]}

  async prepareTransaction(tx:TransactionLike) {
    return new SignerCkbPublicKey(this.client,await this.getIdentity()).prepareTransaction(tx);
  }

  async signMessageRaw(message:string|BytesLike) {
    const response = await this.call('message',{message});
    return String(response.signature);
  }

  async signOnlyTransaction(tx:TransactionLike) {
    const transaction = JSON.parse(JSON.stringify(Transaction.from(tx),(_,value) =>
      typeof value === 'bigint' ? '0x'+value.toString(16) : value));
    const response = await this.call('sign',{transaction});
    return Transaction.from(response.transaction as TransactionLike);
  }

  private async walletIdentity():Promise<{address:string;publicKey:string}> {
    const query = new URLSearchParams(this.resource);
    const response = await fetch(this.endpoint+'/address?'+query,{cache:'no-store'});
    if (!response.ok) throw new Error('Temporary wallet unavailable.');
    return response.json();
  }

  private async call(operation:string,body:Record<string,unknown>) {
    const response = await fetch(this.endpoint+'/sign',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({...body,...this.resource,operation,sessionToken:''}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Temporary wallet request rejected.');
    return result;
  }
}

export function KhieTemporaryWalletProvider({packId,sessionId,resourceId,showRelay=false}:WalletResource&{showRelay?:boolean}) {
  const [endpoint,setEndpoint] = useState('');
  const [status,setStatus] = useState('Starting wallet provider…');
  const [copyStatus,setCopyStatus] = useState('');
  const configuredRelay = process.env.NEXT_PUBLIC_TRYCOVE_KHIE_RELAY_ADDRESS;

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
      const relay = process.env.NEXT_PUBLIC_TRYCOVE_KHIE_RELAY_ADDRESS || DEFAULT_KHIE_RELAY_ADDRESS;
      if (await session.value.connectRelay(relay)) {
        updateStatus('Wallet provider ready. Open the CCC demonstration and pair this wallet.');
      }
    }).catch(error => updateStatus(error instanceof Error ? error.message : 'Wallet provider unavailable.'));

    return () => {active = false;void dispose().catch(() => undefined);};
  },[packId,sessionId,resourceId]);

  return <section className="stack">
    <h3>Trycove temporary wallet</h3>
    <p>{status}</p>
    {endpoint && <details>
      <summary>Pair a compatible CKB application</summary>
      <p>Open the application’s Khie pairing flow and scan or paste this code.</p>
      {showRelay&&configuredRelay&&<>
        <p>If the app asks for a relay, open its advanced Khie settings, paste this address, and connect before entering the pairing code.</p>
        <label>Khie relay address <textarea readOnly value={configuredRelay} onFocus={event=>event.currentTarget.select()}/></label>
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
