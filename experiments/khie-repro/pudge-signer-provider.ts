// Disposable local provider for the funded Phase 1 identity.
// The private key is read from a file outside the checkout and never logged.
import { readFile, writeFile } from 'node:fs/promises';
import { ClientPublicTestnet, SignerCkbPrivateKey, SignerJsonRpcProviderSession } from '@ckb-ccc/core';

const walletPath = process.env.TRYCOVE_PUDGE_WALLET_PATH ?? `${process.env.USERPROFILE ?? process.env.HOME}/.trycove/phase1-pudge/wallet.json`;
const relay = process.env.TRYCOVE_KHIE_RELAY_ADDRESS ?? '/dns4/installations-differential-installation-lace.trycloudflare.com/tcp/443/wss/p2p/12D3KooWFQPNmrWtK8rCwmF3U6MgtvpGYec5Aw5F4WrkS5y3GLJh';
const pairingProtocol = '/nervos-ckb/khie/pairing/0.0.1';
const rpcProtocol = '/nervos-ckb/khie/json-rpc/0.0.1';

async function main() {
  const [{ createLibp2p }, { webSockets }, { circuitRelayTransport }, { noise }, { yamux }, { identify, identifyPush }, { Libp2p }, { multiaddr }] = await Promise.all([
    import('libp2p'), import('@libp2p/websockets'), import('@libp2p/circuit-relay-v2'), import('@chainsafe/libp2p-noise'),
    import('@chainsafe/libp2p-yamux'), import('@libp2p/identify'), import('@ckb-ccc/libp2p'), import('@multiformats/multiaddr'),
  ]);
  const wallet = JSON.parse(await readFile(walletPath, 'utf8')) as { privateKey?: string };
  if (!wallet.privateKey || !/^0x[0-9a-f]{64}$/i.test(wallet.privateKey)) throw new Error('The isolated wallet file is invalid.');
  const signer = new SignerCkbPrivateKey(new ClientPublicTestnet(), wallet.privateKey as `0x${string}`);
  (signer as any).provider = { getNetwork: async () => 'nervos_testnet' };
  const providerSession = SignerJsonRpcProviderSession.open({
    getSigner: () => signer,
    getSignerMetadata: () => ({ name: 'UTXO Global Wallet', icon: '' }),
    connect: async () => signer,
    confirmRequest: async (request) => request.method !== 'sign_transaction' || process.env.TRYCOVE_ALLOW_KHIE_SIGN === '1',
  });
  const node = await createLibp2p({
    addresses: { listen: ['/ip4/127.0.0.1/tcp/0/ws', '/p2p-circuit'] }, transports: [webSockets(), circuitRelayTransport()],
    connectionEncrypters: [noise()], streamMuxers: [yamux()], peerStore: { maxAddressAge: Infinity },
    services: {
      identify: identify(), identifyPush: identifyPush(),
      pairing: Libp2p.pairingService({ protocol: pairingProtocol, name: 'Trycove isolated Pudge identity', pairedPeerTimeoutMs: 30 * 60_000 }, () => true),
      jsonRpc: Libp2p.jsonRpcService({ protocol: rpcProtocol }, async ({ payload }: any) => {
        console.log(JSON.stringify({ rpc: payload.method }));
        try { return await providerSession.value.handle(payload); }
        catch (error) { console.error(JSON.stringify({ rpcError: error instanceof Error ? error.message : String(error) })); throw error; }
      }),
    },
  });
  await node.start();
  const relayController = new Libp2p.RelayConnectionController(node, [relay]);
  await relayController.connect();
  await (node as any).components.transportManager.listen([multiaddr('/p2p-circuit')]);
  const relayPeer = multiaddr(relay).getComponents().find((item: any) => item.name === 'p2p')?.value;
  if (!relayPeer) throw new Error('Relay address is missing its peer ID.');
  const relayCircuit = multiaddr(relay).encapsulate(`/p2p-circuit/p2p/${node.peerId}`);
  const advertised = [...node.getMultiaddrs(), relayCircuit as unknown as ReturnType<typeof node.getMultiaddrs>[number]];
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  console.log(JSON.stringify({ listenAddresses: node.getMultiaddrs().map((item: any) => item.toString()) }));
  const endpoint = await Libp2p.encodePairingEndpoint('https://trycove.net/khie-signer', advertised, node.services.pairing.secret, 'provider');
  await writeFile(process.env.TRYCOVE_KHIE_ENDPOINT_FILE ?? `${process.env.USERPROFILE ?? process.env.HOME}/.trycove/phase1-pudge/provider-endpoint.txt`, endpoint, 'utf8');
  console.log(JSON.stringify({ address: await signer.getRecommendedAddress(), peerId: node.peerId.toString(), relayPeer, endpoint }));
  await new Promise<void>((resolve) => process.once('SIGINT', resolve));
  await relayController.stop(); await providerSession.dispose(); await node.stop();
}

main().catch((error) => { console.error(error instanceof Error ? error.message : 'Khie signer provider failed.'); process.exitCode = 1; });
