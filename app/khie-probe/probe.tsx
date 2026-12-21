'use client';
import {useEffect, useState} from 'react';

const TUNNEL = '/dns4/installations-differential-installation-lace.trycloudflare.com/tcp/443/wss/p2p/12D3KooWFQPNmrWtK8rCwmF3U6MgtvpGYec5Aw5F4WrkS5y3GLJh';
export function KhieProbe() {
  const [status, setStatus] = useState('Idle');
  const [detail, setDetail] = useState('');
  useEffect(() => { let node: any; void (async () => {
    try {
      const [{createLibp2p}, {webSockets}, {circuitRelayTransport}, {noise}, {yamux}, {identify, identifyPush}, {multiaddr}, {Libp2p}] = await Promise.all([
        import('libp2p'), import('@libp2p/websockets'), import('@libp2p/circuit-relay-v2'), import('@chainsafe/libp2p-noise'), import('@chainsafe/libp2p-yamux'), import('@libp2p/identify'), import('@multiformats/multiaddr'), import('@ckb-ccc/libp2p'),
      ]);
      node = await createLibp2p({addresses: {listen: ['/p2p-circuit']}, transports: [webSockets(), circuitRelayTransport()], connectionEncrypters: [noise()], streamMuxers: [yamux()], services: {identify: identify(), identifyPush: identifyPush()}, connectionManager: {dialTimeout: 12_000, maxParallelDials: 1}});
      setStatus(`Browser peer ${node.peerId.toString()} created`);
      const relay = new Libp2p.RelayConnectionController(node, [TUNNEL]);
      const connection = await relay.connect();
      setStatus('WebSocket, Noise and Yamux connection established');
      setDetail(JSON.stringify({remotePeer: connection.remotePeer.toString(), remoteAddr: connection.remoteAddr.toString(), status: connection.status}, null, 2));
      await (node as any).components.transportManager.listen([multiaddr('/p2p-circuit')]);
      await new Promise(resolve => setTimeout(resolve, 5_000));
      setDetail(JSON.stringify({remotePeer: connection.remotePeer.toString(), remoteAddr: connection.remoteAddr.toString(), status: connection.status, advertised: node.getMultiaddrs().map((address: any) => address.toString())}, null, 2));
      await relay.stop();
    } catch (error) { setStatus('Browser transport failed'); setDetail(error instanceof Error ? `${error.name}: ${error.message}` : String(error)); }
  })(); return () => { void node?.stop().catch(() => undefined); }; }, []);
  return <section className="stack"><p className="eyebrow">Khie transport control</p><h1>Browser WebSocket probe</h1><p>{status}</p><pre>{detail}</pre></section>;
}
