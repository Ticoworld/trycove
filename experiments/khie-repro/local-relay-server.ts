export {};

async function main() {
  const [{createLibp2p}, {webSockets}, {circuitRelayServer}, {noise}, {yamux}, {identify, identifyPush}] = await Promise.all([
    import('libp2p'), import('@libp2p/websockets'), import('@libp2p/circuit-relay-v2'),
    import('@chainsafe/libp2p-noise'), import('@chainsafe/libp2p-yamux'), import('@libp2p/identify'),
  ]);
  const port = Number(process.env.TRYCOVE_KHIE_RELAY_PORT ?? '8787');
  const node = await createLibp2p({
    addresses: {listen: [`/ip4/127.0.0.1/tcp/${port}/ws`]},
    transports: [webSockets()], connectionEncrypters: [noise()], streamMuxers: [yamux()],
    services: {identify: identify(), identifyPush: identifyPush(), circuitRelay: circuitRelayServer()},
  });
  if (node.status !== 'started') await node.start();
  console.log(JSON.stringify({relay: node.getMultiaddrs().map(String), peerId: node.peerId.toString()}));
  await new Promise<void>(() => undefined);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
