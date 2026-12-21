'use client';

import {useEffect, useRef, useState} from 'react';
import {ClientPublicTestnet, SignerCkbPrivateKey, hexFrom} from '@ckb-ccc/core';

const PEER = '/dns4/thrall.fiber.channel/tcp/443/wss/p2p/Qmes1EBD4yNo9Ywkfe6eRw9tG1nVNGLDmMud1xJMsoYFKy';
const keyStorage = 'trycove:fiber:testnet-key:v1';
const ckbKeyStorage = 'trycove:fiber:testnet-ckb-key:v1';
const toBytes = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));
const toBase64 = (value: Uint8Array) => btoa(String.fromCharCode(...value));

export function FiberPlayground() {
  const fiber = useRef<any>(null);
  const [status, setStatus] = useState('Checking browser isolation…');
  const [info, setInfo] = useState<any>();
  const [peers, setPeers] = useState<any>();
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');

  useEffect(() => () => { void fiber.current?.stop().catch(() => undefined); }, []);

  async function start() {
    setError('');
    if (!window.crossOriginIsolated) { setError('Fiber WASM needs a cross-origin isolated HTTPS page.'); return; }
    try {
      const {Fiber, randomSecretKey} = await import('@nervosnetwork/fiber-js');
      const stored = localStorage.getItem(keyStorage);
      const storedCkb = localStorage.getItem(ckbKeyStorage);
      const key = stored ? toBytes(stored) : randomSecretKey();
      const ckbKey = storedCkb ? toBytes(storedCkb) : randomSecretKey();
      localStorage.setItem(keyStorage, toBase64(key));
      localStorage.setItem(ckbKeyStorage, toBase64(ckbKey));
      const instance = new Fiber();
      const config = instance.getDefaultConfig('testnet', 'https://testnet.ckbapp.dev/')
        .replace(/bootnode_addrs:\n(?:\s+- .*\n)+/, `bootnode_addrs:\n    - "${PEER}"\n`)
        .replace('announce_listening_addr: true', 'announce_listening_addr: false');
      await instance.start(config, key, ckbKey, undefined, 'info', 'trycove:testnet:fiber');
      fiber.current = instance;
      try {
        await Promise.race([instance.connectPeer({address: PEER, save: true}), new Promise((_, reject) => setTimeout(() => reject(new Error('Fiber WSS peer connection timed out.')), 10_000))]);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Fiber WSS peer connection failed.');
      }
      const node = await instance.nodeInfo();
      const signer = new SignerCkbPrivateKey(new ClientPublicTestnet(), hexFrom(ckbKey) as `0x${string}`);
      setAddress(await signer.getRecommendedAddress());
      setInfo(node);
      setPeers(await instance.listPeers());
      setStatus('Browser Fiber node is running.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Fiber WASM failed to start.'); setStatus('Fiber startup failed.'); }
  }

  async function refresh() {
    if (!fiber.current) return;
    try { setInfo(await fiber.current.nodeInfo()); setPeers(await fiber.current.listPeers()); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Fiber state read failed.'); }
  }

  return <section className="stack" aria-labelledby="fiber-title">
    <p className="eyebrow">Phase 2 · browser-native Fiber</p>
    <h1 id="fiber-title">Fiber testnet playground</h1>
    <p>{status}</p>
    <p>This page starts the official Fiber WASM node inside this browser and stores its node state in IndexedDB. It does not run a local node.</p>
    {!info && <button className="button" type="button" onClick={() => void start()}>Start browser Fiber node</button>}
    {error && <p role="alert">{error}</p>}
    {info && <dl><dt>Node pubkey</dt><dd><code>{info.pubkey}</code></dd><dt>Network</dt><dd>Testnet</dd><dt>CKB funding address</dt><dd><code>{address}</code></dd><dt>Peers</dt><dd>{peers?.peers?.length ?? 0}</dd></dl>}
    {info && <><p>Fund this browser-specific address with Testnet CKB, then use the official Fiber channel flow. The page keeps the Fiber key in this browser profile only.</p><a className="button secondary" href="https://faucet.nervos.org/" target="_blank" rel="noreferrer">Open Testnet faucet</a><button className="button secondary" type="button" onClick={() => void refresh()}>Refresh Fiber state</button></>}
  </section>;
}
