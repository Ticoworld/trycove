'use client';

import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {useRouter} from 'next/navigation';
import {fixedPointToString} from '@ckb-ccc/core';
import type {Channel, Fiber, GetInvoiceResult, HexString, NodeInfoResult} from '@nervosnetwork/fiber-js';
import {
  channelCapacity, ckbClient, connectRouter, createBrowserFiber, fundingAddress,
  fiberStorageKey, newPreimage, oneCkb, readPayments, recordPayment, router, rpcNumber, type PaymentRecord,
} from './browser-fiber';
import {fiberBrowserSigner} from './browser-fiber';
import {fiberReturnKey,submitFiberReturn} from './browser-fiber-return';

const openingKey = 'trycove:fiber:testnet:opening:v1';
const maxPaymentFee = oneCkb;
const subscribeToHydration=()=>()=>{};
type Receipt = PaymentRecord & {status: string};
type ManagedFunding = {
  expiresAt: number;
  amountCkb: number;
  challenge: string;
  allocation?: {state:string;address:string;returnAddress:string;payoutTx:string|null;returnTx:string|null;returnedShannons:string|null};
  request: (publicKey:string,signature:string) => Promise<string>;
  confirmReturn: (hash:string) => Promise<string|null>;
};
type Snapshot = {
  info: NodeInfoResult;
  address: string;
  balance?: bigint;
  connected: boolean;
  channel?: Channel;
  settlement?: string;
  opening: boolean;
  receipts: Receipt[];
  lastInvoice?: GetInvoiceResult;
};

async function readSnapshot(node: Fiber, sessionId?: string, initial=false): Promise<Snapshot> {
  const [info,channels,peers] = await Promise.all([
    node.nodeInfo(),node.listChannels({pubkey:router.pubkey,include_closed:true}),node.listPeers(),
  ]);
  const client = ckbClient();
  const address = fundingAddress(info, client);
  const channel = channels.channels.reduce<Channel | undefined>((latest, current) =>
    !latest || BigInt(current.created_at) > BigInt(latest.created_at) ? current : latest, undefined);
  const storedOpening = fiberStorageKey(openingKey, sessionId);
  if (channel && channel.state.state_name !== 'Closed') localStorage.removeItem(storedOpening);
  const connected = peers.peers.some(peer => peer.pubkey === router.pubkey);
  if(initial)return {info,address:address.toString(),connected,channel,
    opening:localStorage.getItem(storedOpening)!==null,receipts:[]};
  const [balance, settlement] = await Promise.all([
    client.getBalanceSingle(address.script).catch(() => undefined),
    channel?.shutdown_transaction_hash ? client.getTransaction(channel.shutdown_transaction_hash)
      .then(result => result?.status).catch(() => undefined) : undefined,
  ]);
  let lastInvoice: GetInvoiceResult | undefined;
  const receipts: Receipt[] = [];
  for (const entry of readPayments(sessionId).slice(0, 12)) {
    let status = 'Awaiting reconciliation';
    try {
      if (entry.direction === 'sent') status = (await node.getPayment({payment_hash: entry.hash})).status;
      else {
        const invoice = await node.getInvoice({payment_hash: entry.hash});
        lastInvoice ??= invoice;
        status = invoice.status;
      }
    } catch { /* A missing RPC result never authorizes another submission. */ }
    receipts.push({...entry, status});
  }
  return {info, address: address.toString(), balance, connected, channel, settlement,
    opening: localStorage.getItem(storedOpening) !== null, receipts, lastInvoice};
}

export function FiberPlayground({sessionId,managed}: {sessionId?: string;managed?: ManagedFunding}) {
  const hydrated=useSyncExternalStore(subscribeToHydration,()=>true,()=>false);
  const node = useRef<Fiber | undefined>(undefined);
  const stop = useRef<(() => void) | undefined>(undefined);
  const operation = useRef(false);
  const actionRevision = useRef(0);
  const mounted = useRef(false);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [invoice, setInvoice] = useState('');
  const [fundingNote,setFundingNote] = useState('');
  const [returnHash,setReturnHash] = useState('');
  const pageRouter = useRouter();
  const waitingForPayout = managed?.allocation?.state === 'reserved' || Boolean(fundingNote && !managed?.allocation);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stop.current?.(); };
  }, []);

  useEffect(() => {
    if (!waitingForPayout) return;
    const timer = setInterval(() => pageRouter.refresh(),8000);
    return () => clearInterval(timer);
  }, [waitingForPayout,pageRouter]);

  const running = snapshot !== undefined;
  useEffect(() => {
    if (!running) return;
    let polling = false;
    const timer = window.setInterval(() => {
      const instance = node.current;
      if (!instance || polling || operation.current || document.hidden) return;
      const revision = actionRevision.current;
      polling = true;
      void readSnapshot(instance, sessionId).then(result => {
        if (mounted.current && node.current === instance && actionRevision.current === revision) setSnapshot(result);
      }).catch(() => { /* The manual refresh reports errors. */ }).finally(() => {
        polling = false;
      });
    }, 8000);
    return () => window.clearInterval(timer);
  }, [running, sessionId]);

  async function refresh(instance: Fiber) {
    const result = await readSnapshot(instance, sessionId);
    if (mounted.current) setSnapshot(result);
    return result;
  }

  async function start() {
    if (operation.current || node.current) return;
    if (!window.crossOriginIsolated || !navigator.locks) {
      setError('Open Fiber directly in a browser that supports cross-origin isolation and Web Locks.');
      return;
    }
    operation.current = true;
    performance.clearMeasures('Trycove Fiber module');
    performance.clearMeasures('Trycove Fiber worker startup');
    performance.clearMeasures('Trycove Fiber local state');
    performance.clearMeasures('Trycove Fiber peer connection');
    const startAt=performance.now();
    let initializationAt=startAt;
    setBusy('Loading the Fiber browser engine…');
    setError('');
    let release!: () => void;
    const stopped = new Promise<void>(resolve => { release = resolve; });
    stop.current = release;
    try {
      await navigator.locks.request(fiberStorageKey('trycove:fiber:testnet', sessionId), {ifAvailable: true}, async lock => {
        if (!lock) throw new Error('Fiber is already running in another tab in this browser.');
        try {
          const instance = await createBrowserFiber(value => { node.current = value; }, sessionId,()=>{
            initializationAt=performance.now();
            performance.measure('Trycove Fiber module',{start:startAt,end:initializationAt});
            if(mounted.current)setBusy('Starting Fiber and opening browser storage…');
          });
          if (!mounted.current) return;
          const readyAt=performance.now();
          performance.measure('Trycove Fiber worker startup',{start:initializationAt,end:readyAt});
          setBusy('Reading local channel state…');
          const initial=await readSnapshot(instance,sessionId,true);
          if(!mounted.current)return;
          setSnapshot(initial);
          performance.measure('Trycove Fiber local state',{start:readyAt,end:performance.now()});
          operation.current = false;
          if (mounted.current) setBusy('');
          const revision=actionRevision.current;
          const peerAt=performance.now();
          void (async()=>{
            await connectRouter(instance).then(()=>performance.measure('Trycove Fiber peer connection',{start:peerAt,end:performance.now()}),
              ()=>undefined);
            const current=await readSnapshot(instance,sessionId);
            if(mounted.current && node.current===instance && revision===actionRevision.current)setSnapshot(current);
          })().catch(() => { /* Periodic and manual refresh remain available. */ });
          await stopped;
        } finally {
          await node.current?.stop().catch(() => undefined);
          node.current = undefined;
        }
      });
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : 'Fiber could not start.');
    } finally {
      operation.current = false;
      if (mounted.current) setBusy('');
    }
  }

  async function run(label: string, action: (instance: Fiber) => Promise<void>) {
    const instance = node.current;
    if (!instance || operation.current) return;
    actionRevision.current++;
    operation.current = true;
    setBusy(label);
    setError('');
    try { await action(instance); }
    catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : 'Fiber could not complete the operation.'); }
    finally {
      operation.current = false;
      if (mounted.current) setBusy('');
    }
  }

  async function open(instance: Fiber) {
    const current = await refresh(instance);
    if (managed && (managed.allocation?.state !== 'paid' || managed.allocation.address !== current.address ||
      Date.now() >= managed.expiresAt || current.channel)) throw new Error('A confirmed, active allocation is required to open the trial channel.');
    if (!current.connected || current.opening || (current.channel &&
      (current.channel.state.state_name !== 'Closed' || current.settlement !== 'committed'))) {
      throw new Error('Wait for the existing channel to settle and reconnect to the testnet peer.');
    }
    if (current.balance === undefined || current.balance <= channelCapacity) {
      throw new Error('Channel funding requires 500 testnet CKB plus transaction fees in this browser’s funding address.');
    }
    localStorage.setItem(fiberStorageKey(openingKey, sessionId), 'requested');
    setSnapshot({...current, opening: true});
    await instance.openChannel({pubkey: router.pubkey, funding_amount: rpcNumber(channelCapacity), public: true});
    await refresh(instance);
  }

  async function send(instance: Fiber) {
    if (managed && (Date.now() >= managed.expiresAt || managed.allocation?.returnTx)) throw new Error('The trial has moved to recovery.');
    const input = invoice.trim();
    if (input.length > 4096 || !/^fibt/i.test(input)) throw new Error('Enter a Fiber testnet invoice for exactly 1 CKB.');
    const parsed = (await instance.parseInvoice({invoice: input})).invoice;
    if (parsed.currency !== 'Fibt' || !parsed.amount || BigInt(parsed.amount) !== oneCkb ||
      parsed.data.attrs.some(value => 'UdtScript' in value)) {
      throw new Error('Enter a Fiber testnet invoice for exactly 1 CKB.');
    }
    const hash = parsed.data.payment_hash;
    const existing = readPayments(sessionId).filter(item => item.direction === 'sent');
    if (existing.some(item => item.hash === hash)) throw new Error('That invoice is already in this browser’s payment history.');
    const last = existing[0];
    if (last) {
      const previous = await instance.getPayment({payment_hash: last.hash}).catch(() => undefined);
      if (previous?.status !== 'Success' && previous?.status !== 'Failed') {
        throw new Error('Refresh the previous payment’s status before making another payment.');
      }
    }
    const params = {invoice: input, max_fee_amount: rpcNumber(maxPaymentFee), max_parts: '0x1' as HexString,
      trampoline_hops: [router.pubkey]};
    await instance.sendPayment({...params, dry_run: true});
    recordPayment(hash, 'sent', sessionId);
    try { await instance.sendPayment(params); }
    finally { await refresh(instance); }
  }

  const channel = snapshot?.channel;
  const fundingTx = channel && /^0x[0-9a-f]{72}$/i.test(channel.channel_outpoint) ? channel.channel_outpoint.slice(0, 66) : undefined;
  const ready = snapshot?.connected && channel?.state.state_name === 'ChannelReady' && channel.enabled;
  const fundingExpired = managed && Date.now() >= managed.expiresAt;
  const returnPending = managed && sessionId && snapshot && Boolean(localStorage.getItem(fiberReturnKey(sessionId)));
  const canReturn = managed?.allocation?.state === 'paid' && snapshot?.address === managed.allocation.address &&
    (!channel || (channel.state.state_name === 'Closed' && snapshot?.settlement === 'committed')) && !snapshot?.opening;
  const managedCanOpen = !sessionId || Boolean(managed?.allocation?.state === 'paid' && !fundingExpired && !returnPending && !channel && !managed.allocation.returnTx);
  const buttonDisabled = !hydrated || Boolean(busy);
  return <section className="stack" aria-labelledby="fiber-title">
    <h1 id="fiber-title">Fiber testnet playground</h1>
    <p>Run a Fiber node in this browser, open a testnet channel, and exchange 1 CKB payments.</p>
    {busy && <p role="status">{busy}</p>}
    {error && <p role="alert">{error}</p>}
    {!snapshot && <button className="button" disabled={buttonDisabled} type="button" onClick={() => void start()}>Start browser Fiber node</button>}
    {snapshot && <>
      <dl>
        <dt>Fiber node</dt><dd style={{overflowWrap: 'anywhere'}}><code>{snapshot.info.pubkey}</code></dd>
        <dt>Testnet peer</dt><dd>{snapshot.connected ? 'Connected to Bottle' : 'Disconnected'}</dd>
        <dt>CKB funding address</dt><dd style={{overflowWrap: 'anywhere'}}><code>{snapshot.address}</code>{' '}
          <button className="button secondary" type="button" onClick={() => void navigator.clipboard.writeText(snapshot.address)
            .catch(() => setError('Select and copy the displayed address.'))}>Copy address</button></dd>
        <dt>Spendable on-chain balance</dt><dd>{snapshot.balance === undefined ? 'Unavailable' : `${fixedPointToString(snapshot.balance)} CKB`}</dd>
        <dt>Channel</dt><dd>{channel?.state.state_name ?? (snapshot.opening ? 'Awaiting channel status' : 'Not open')}</dd>
        {channel && <><dt>Outbound balance</dt><dd>{fixedPointToString(BigInt(channel.local_balance))} CKB</dd>
          <dt>Inbound balance</dt><dd>{fixedPointToString(BigInt(channel.remote_balance))} CKB</dd></>}
        {fundingTx && <><dt>Channel funding transaction</dt><dd style={{overflowWrap: 'anywhere'}}>
          <a href={`https://pudge.explorer.nervos.org/transaction/${fundingTx}`} target="_blank" rel="noreferrer"><code>{fundingTx}</code></a>
        </dd></>}
        {channel?.shutdown_transaction_hash && <><dt>Channel close transaction</dt><dd style={{overflowWrap: 'anywhere'}}><code>{channel.shutdown_transaction_hash}</code> · {snapshot.settlement ?? 'Awaiting confirmation'}</dd></>}
      </dl>
      <div className="bar">
        <button className="button secondary" type="button" disabled={buttonDisabled} onClick={() => void run('Checking Fiber state…', async instance => { await refresh(instance); })}>Refresh state</button>
        {!snapshot.connected && <button className="button secondary" type="button" disabled={buttonDisabled} onClick={() => void run('Connecting to the testnet peer…', async instance => { await connectRouter(instance); await refresh(instance); })}>Reconnect</button>}
      </div>
      <section className="stack" aria-label="Channel funding">
        <h2>Open a testnet channel</h2>
        <p>Opening a channel needs 500 testnet CKB plus fees. In the hosted trial, the channel was ready about 96 seconds after opening. Payout confirmation can take several minutes before that. This browser retains the testnet keys and channel state between visits.</p>
        {managed && sessionId && <div id="fiber-room-funding" className="stack">
          {managed.allocation?.payoutTx && <a href={`https://pudge.explorer.nervos.org/transaction/${managed.allocation.payoutTx}`}>View verified trial payout</a>}
          {!managed.allocation && !fundingExpired && <button className="button secondary" type="button" disabled={buttonDisabled || Boolean(fundingNote)} onClick={() => void run('Reserving testnet funding…', async () => {
            const signer = fiberBrowserSigner(sessionId);
            if (await signer.getRecommendedAddress() !== snapshot.address) throw new Error('The wallet does not match this Fiber node.');
            const [publicKey, signature] = await Promise.all([signer.getIdentity(),signer.signMessageRaw(managed.challenge)]);
            if (await managed.request(publicKey,signature) !== snapshot.address) throw new Error('The allocation address did not match this Fiber node.');
            setFundingNote('Funding for this browser is reserved.');
          })}>Request {managed.amountCkb} testnet CKB</button>}
          {waitingForPayout && <p role="status">Funding reserved. Awaiting verified payout.</p>}
          {fundingExpired && <p>Trial spending has expired. You can close an existing channel and return the balance.</p>}
        </div>}
        <div className="bar">
          {!sessionId && <a className="button secondary" href="https://faucet.nervos.org/" target="_blank" rel="noreferrer">Open Testnet faucet</a>}
          <button className="button" type="button" disabled={buttonDisabled || !managedCanOpen || !snapshot.connected || snapshot.opening || (snapshot.balance ?? 0n) <= channelCapacity ||
            Boolean(channel && (channel.state.state_name !== 'Closed' || snapshot.settlement !== 'committed'))} onClick={() => void run('Requesting a channel…', open)}>Open 500 CKB channel</button>
        </div>
      </section>
      {ready && !fundingExpired && <section className="stack" aria-label="Testnet payments">
        <h2>Send or receive 1 CKB</h2>
        <form className="stack" onSubmit={event => {event.preventDefault(); void run('Checking and sending the invoice payment…', send);}}>
          <label htmlFor="fiber-send-invoice">Fiber testnet invoice</label>
          <textarea id="fiber-send-invoice" value={invoice} onChange={event => setInvoice(event.target.value)} maxLength={4096} required />
          <p>Maximum routing fee: 1 testnet CKB.</p>
          <button className="button" disabled={buttonDisabled || BigInt(channel.local_balance) < oneCkb + maxPaymentFee} type="submit">Pay 1 CKB invoice</button>
        </form>
        <button className="button secondary" type="button" disabled={buttonDisabled || BigInt(channel.remote_balance) < oneCkb} onClick={() => void run('Creating an invoice…', async instance => {
          // Supported by the v0.10.1 RPC. The wrapper's types omit this field.
          const params = {amount: rpcNumber(oneCkb), currency: 'Fibt' as const, payment_preimage: newPreimage(),
            expiry: '0xe10' as HexString, allow_trampoline_routing: true};
          const result = await instance.newInvoice(params);
          recordPayment(result.invoice.data.payment_hash, 'received', sessionId);
          await refresh(instance);
        })}>Create 1 CKB invoice</button>
      </section>}
      {snapshot.lastInvoice && <label htmlFor="fiber-receive-invoice">Latest receive invoice · {snapshot.lastInvoice.status}
        <textarea id="fiber-receive-invoice" readOnly value={snapshot.lastInvoice.invoice_address} onFocus={event => event.currentTarget.select()} />
      </label>}
      {snapshot.receipts.length > 0 && <section className="stack" aria-label="Payment history">
        <h2>Payment history</h2>
        <ul>{snapshot.receipts.map(item => <li key={`${item.direction}:${item.hash}`} style={{overflowWrap: 'anywhere'}}>{item.direction === 'sent' ? 'Sent' : 'Received'} · {item.status} · <code>{item.hash}</code></li>)}</ul>
      </section>}
      {ready && <button className="button secondary" type="button" disabled={buttonDisabled} onClick={() => void run('Requesting cooperative channel close…', async instance => {
        await instance.shutdownChannel({channel_id: channel.channel_id, force: false});
        await refresh(instance);
      })}>Close channel to browser wallet</button>}
      {managed?.allocation?.returnTx && <p>Returned {fixedPointToString(BigInt(managed.allocation.returnedShannons!))} CKB to the funding pool. <a href={`https://pudge.explorer.nervos.org/transaction/${managed.allocation.returnTx}`}>View verified return</a></p>}
      {canReturn && sessionId && managed?.allocation && !managed.allocation.returnTx && <div className="stack">
        <button className="button secondary" type="button" disabled={buttonDisabled} onClick={() => void run('Checking the return to the funding pool…', async instance => {
          const latest = await refresh(instance);
          if (latest.opening || (latest.channel && (latest.channel.state.state_name !== 'Closed' || latest.settlement !== 'committed'))) throw new Error('Wait for the channel close to commit.');
          const hash = await submitFiberReturn(sessionId,managed.allocation!.address,managed.allocation!.returnAddress);
          setReturnHash(hash);
          await managed.confirmReturn(hash);
        })}>{returnPending || returnHash ? 'Check return to funding pool' : 'Return spendable CKB to funding pool'}</button>
        {returnHash && <p><a href={`https://pudge.explorer.nervos.org/transaction/${returnHash}`}>View submitted return</a>. Trycove verifies the return after six confirmations.</p>}
      </div>}
    </>}
  </section>;
}
