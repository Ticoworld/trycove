export {};

const tunnel = process.env.TRYCOVE_KHIE_RELAY_ADDRESS ??
  '/dns4/installations-differential-installation-lace.trycloudflare.com/tcp/443/wss/p2p/12D3KooWFQPNmrWtK8rCwmF3U6MgtvpGYec5Aw5F4WrkS5y3GLJh';

async function main() {
  const [{createLibp2p}, {webSockets}, {noise}, {yamux}, {identify, identifyPush}, {multiaddr}] = await Promise.all([
    import('libp2p'), import('@libp2p/websockets'), import('@chainsafe/libp2p-noise'),
    import('@chainsafe/libp2p-yamux'), import('@libp2p/identify'), import('@multiformats/multiaddr'),
  ]);
  const address = multiaddr(tunnel);
  const expectedPeer = address.getComponents().find((component: any) => component.name === 'p2p')?.value;
  const node = await createLibp2p({
    addresses: {listen: []}, transports: [webSockets()], connectionEncrypters: [noise()],
    streamMuxers: [yamux()], services: {identify: identify(), identifyPush: identifyPush()},
    connectionManager: {dialTimeout: 12_000, maxParallelDials: 1},
  });
  console.log(JSON.stringify({stage: 'created', localPeer: node.peerId.toString(), expectedPeer, address: address.toString()}));
  try {
    const connection = await node.dial(address as any, {signal: AbortSignal.timeout(12_000)});
    console.log(JSON.stringify({stage: 'dialled', status: connection.status, remotePeer: connection.remotePeer.toString(), remoteAddr: connection.remoteAddr.toString(), direct: connection.direct}));
    const peer = await node.peerStore.get(connection.remotePeer);
    console.log(JSON.stringify({stage: 'peer-store', addresses: peer.addresses.map((item: any) => item.multiaddr.toString()), expectedMatches: !expectedPeer || connection.remotePeer.toString() === expectedPeer}));
    const holdSeconds = Number(process.env.TRYCOVE_KHIE_RELAY_PROBE_HOLD_SECONDS ?? '0');
    if (!Number.isInteger(holdSeconds) || holdSeconds < 0 || holdSeconds > 325) throw new Error('Invalid bounded probe duration.');
    if (holdSeconds) {
      const started = performance.now();
      const state = await new Promise(resolve => {
        const timer = setTimeout(() => resolve('still-open'), holdSeconds * 1000);
        connection.addEventListener('close', () => {clearTimeout(timer); resolve('closed');}, {once:true});
      });
      console.log(JSON.stringify({stage: 'authenticated-connection-hold', state, elapsedSeconds: (performance.now()-started)/1000}));
    }
    await connection.close();
  } catch (error) {
    const failure = error as any;
    console.error(JSON.stringify({stage: 'failed', name: failure?.name, message: failure?.message, stack: failure?.stack}));
    process.exitCode = 1;
  } finally { await node.stop(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
