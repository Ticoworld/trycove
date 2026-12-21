import {readFile,writeFile} from 'node:fs/promises';

async function main() {
  const [{createLibp2p}, {webSockets}, {circuitRelayServer}, {noise}, {yamux}, {identify, identifyPush}] = await Promise.all([
    import('libp2p'), import('@libp2p/websockets'), import('@libp2p/circuit-relay-v2'),
    import('@chainsafe/libp2p-noise'), import('@chainsafe/libp2p-yamux'), import('@libp2p/identify'),
  ]);
  const port = Number(process.env.TRYCOVE_KHIE_RELAY_PORT ?? '8787');
  const keyFile = process.env.TRYCOVE_KHIE_RELAY_KEY_FILE;
  const publicHost = process.env.TRYCOVE_KHIE_RELAY_PUBLIC_HOST;
  if (publicHost && (!keyFile || !/^[a-z0-9.-]+$/i.test(publicHost))) throw new Error('A public relay needs a valid host and persistent identity file.');
  const privateKey = keyFile ? await loadRelayKey(keyFile) : undefined;
  const node = await createLibp2p({
    privateKey,
    addresses: {listen: [`/ip4/127.0.0.1/tcp/${port}/ws`],announce:publicHost?[`/dns4/${publicHost}/tcp/443/wss`]:undefined},
    transports: [webSockets()], connectionEncrypters: [noise()], streamMuxers: [yamux()],
    services: {identify: identify(), identifyPush: identifyPush(), circuitRelay: circuitRelayServer()},
  });
  if (node.status !== 'started') await node.start();
  console.log(JSON.stringify({relay: node.getMultiaddrs().map(String), peerId: node.peerId.toString()}));
  await new Promise<void>(resolve=>{process.once('SIGINT',resolve);process.once('SIGTERM',resolve);});
  await node.stop();
}

async function loadRelayKey(file:string) {
  const {generateKeyPair,privateKeyFromProtobuf,privateKeyToProtobuf}=await import('@libp2p/crypto/keys');
  try {return privateKeyFromProtobuf(await readFile(file));}
  catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  const key=await generateKeyPair('Ed25519');
  await writeFile(file,privateKeyToProtobuf(key),{flag:'wx',mode:0o600});
  return key;
}

main().catch(error => { console.error(error); process.exitCode = 1; });
