// Disposable, local-only Khie control. It uses the pinned libp2p and CCC
// packages from this checkout and never touches Trycove databases or keys.
export {};
let createLibp2p: any, webSockets: any, circuitRelayServer: any, circuitRelayTransport: any;
let noise: any, yamux: any, identify: any, identifyPush: any, Libp2p: any, multiaddr: any;

const pairingProtocol = '/nervos-ckb/khie/pairing/0.0.1';
const rpcProtocol = '/nervos-ckb/khie/json-rpc/0.0.1';

async function makeNode(role: 'relay' | 'provider' | 'connector') {
  const services: any = {identify: identify(), identifyPush: identifyPush()};
  if (role === 'relay') services.circuitRelay = circuitRelayServer();
  else {
    services.pairing = Libp2p.pairingService({protocol: pairingProtocol, pairedPeerTimeoutMs: 60_000}, () => true);
    services.jsonRpc = Libp2p.jsonRpcService({protocol: rpcProtocol}, ({payload}: any) => ({jsonrpc: '2.0', id: payload.id, result: []}));
  }
  const node = await createLibp2p({
    addresses: {listen: role === 'relay' ? ['/ip4/127.0.0.1/tcp/0/ws'] : ['/p2p-circuit']},
    transports: [webSockets(), circuitRelayTransport()],
    connectionEncrypters: [noise()], streamMuxers: [yamux()], services,
  });
  if (node.status !== 'started') await node.start();
  return node;
}

async function main() {
  ({createLibp2p} = await import('libp2p'));
  ({webSockets} = await import('@libp2p/websockets'));
  ({circuitRelayServer, circuitRelayTransport} = await import('@libp2p/circuit-relay-v2'));
  ({noise} = await import('@chainsafe/libp2p-noise'));
  ({yamux} = await import('@chainsafe/libp2p-yamux'));
  ({identify, identifyPush} = await import('@libp2p/identify'));
  ({Libp2p} = await import('@ckb-ccc/libp2p'));
  ({multiaddr} = await import('@multiformats/multiaddr'));
  const relay = await makeNode('relay');
  const relayBase = relay.getMultiaddrs()[0];
  const relayAddress = relayBase.toString().includes(`/p2p/${relay.peerId.toString()}`)
    ? relayBase
    : relayBase.encapsulate(`/p2p/${relay.peerId.toString()}`);
  const provider = await makeNode('provider');
  const connector = await makeNode('connector');
  const providerRelay = new Libp2p.RelayConnectionController(provider, [relayAddress.toString()]);
  const connectorRelay = new Libp2p.RelayConnectionController(connector, [relayAddress.toString()]);
  console.log('relay', relayAddress.toString());
  await Promise.race([providerRelay.connect(), new Promise((_, reject) => setTimeout(() => reject(new Error('provider relay timeout')), 10_000))]);
  await Promise.race([connectorRelay.connect(), new Promise((_, reject) => setTimeout(() => reject(new Error('connector relay timeout')), 10_000))]);
  await (provider as any).components.transportManager.listen([multiaddr('/p2p-circuit')]);
  await (connector as any).components.transportManager.listen([multiaddr('/p2p-circuit')]);
  const providerEndpoint = await Libp2p.encodePairingEndpoint(
    'http://127.0.0.1:3000/khie-control', provider.getMultiaddrs(), provider.services.pairing.secret, 'provider',
  );
  const target = await Libp2p.decodePairingEndpoint(providerEndpoint, 'provider');
  let paired = false;
  const pairedPromise = new Promise<void>(resolve => connector.services.pairing.onPaired(() => { paired = true; resolve(); }));
  await connector.services.pairing.pair(target, {signal: AbortSignal.timeout(10_000)});
  await Promise.race([pairedPromise, new Promise((_, reject) => setTimeout(() => reject(new Error('pairing event timeout')), 10_000))]);
  if (!paired || !provider.services.pairing.isPaired(connector.peerId)) throw new Error('Khie pairing did not establish on both peers');
  console.log(JSON.stringify({ok: true, relay: relayAddress.toString(), provider: provider.peerId.toString(), connector: connector.peerId.toString(), endpointRole: new URL(providerEndpoint).hash.includes('role=provider')}, null, 2));
  await Promise.all([providerRelay.stop(), connectorRelay.stop(), provider.stop(), connector.stop(), relay.stop()]);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
