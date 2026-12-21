// Independent Khie control. Pairs a native connector with the Trycove signer,
// prepares one ordinary Pudge transfer back to the same identity, and stops
// before broadcast unless TRY COVE_ALLOW_KHIE_BROADCAST is explicitly enabled.
import { ClientPublicTestnet, SignerJsonRpc, Transaction } from '@ckb-ccc/core';

const endpoint = process.env.TRYCOVE_KHIE_PROVIDER_ENDPOINT;
const relay = process.env.TRYCOVE_KHIE_RELAY_ADDRESS ?? '/dns4/installations-differential-installation-lace.trycloudflare.com/tcp/443/wss/p2p/12D3KooWFQPNmrWtK8rCwmF3U6MgtvpGYec5Aw5F4WrkS5y3GLJh';
const walletPath = process.env.TRYCOVE_PUDGE_WALLET_PATH ?? `${process.env.USERPROFILE ?? process.env.HOME}/.trycove/phase1-pudge/wallet.json`;

async function main() {
  if (!endpoint) throw new Error('Set TRYCOVE_KHIE_PROVIDER_ENDPOINT to the current provider endpoint.');
  const [{ createLibp2p }, { webSockets }, { circuitRelayTransport }, { noise }, { yamux }, { identify, identifyPush }, { Libp2p }, { multiaddr }] = await Promise.all([
    import('libp2p'), import('@libp2p/websockets'), import('@libp2p/circuit-relay-v2'), import('@chainsafe/libp2p-noise'),
    import('@chainsafe/libp2p-yamux'), import('@libp2p/identify'), import('@ckb-ccc/libp2p'), import('@multiformats/multiaddr'),
  ]);
  const node = await createLibp2p({ addresses: { listen: ['/p2p-circuit'] }, transports: [webSockets(), circuitRelayTransport()], connectionEncrypters: [noise()], streamMuxers: [yamux()], services: { identify: identify(), identifyPush: identifyPush(), pairing: Libp2p.pairingService({ protocol: '/nervos-ckb/khie/pairing/0.0.1', pairedPeerTimeoutMs: 10 * 60_000 }, () => true) } });
  await node.start();
  const target = await Libp2p.decodePairingEndpoint(endpoint, 'provider');
  const paired = await node.services.pairing.pair(target, { signal: AbortSignal.timeout(20_000) });
  const transport = new Libp2p.JsonRpcTransportLibp2p(node, paired, { protocol: '/nervos-ckb/khie/json-rpc/0.0.1' });
  const client = new ClientPublicTestnet();
  const signer = await SignerJsonRpc.new(client, { transport });
  await signer.connect();
  const address = await signer.getRecommendedAddressObj();
  const cells = await client.findCellsPaged({ script: address.script, scriptType: 'lock', scriptSearchMode: 'exact' }, 'asc', 1);
  const source = cells.objects?.[0];
  if (!source) throw new Error('The funded identity has no ordinary live CKB cell.');
  const fee = 100_000n;
  const tx = Transaction.from({ inputs: [{ previousOutput: source.outPoint }], outputs: [{ capacity: source.cellOutput.capacity - fee, lock: address.script }], outputsData: ['0x'] });
  const prepared = await signer.prepareTransaction(tx);
  const signed = await signer.signOnlyTransaction(prepared);
  const digest = signed.hash();
  console.log(JSON.stringify({ address: await address.toString(), inputCapacity: source.cellOutput.capacity.toString(), fee: fee.toString(), digest, signedTransaction: signed.toHex(), broadcasted: false }));
  if (process.env.TRYCOVE_ALLOW_KHIE_BROADCAST === '1') {
    const hash = await client.sendTransaction(signed);
    console.log(JSON.stringify({ broadcasted: true, hash }));
  }
  await node.stop();
}

main().catch((error) => { console.error(error instanceof Error ? error.message : 'Standard Khie transfer control failed.'); process.exitCode = 1; });
