import {ClientPublicTestnet, SignerCkbPrivateKey, SignerJsonRpc, SignerJsonRpcProviderSession, Transaction} from '@ckb-ccc/core';
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {KhieSignerSession} from '../../lib/trials/khie-signer-session';
import {PUDGE_RPC_URL} from '../../lib/trials/pudge-chain';

export const client = new ClientPublicTestnet({url:PUDGE_RPC_URL, fallbacks:[]});

export async function qualificationWallet(directory: string, expectedAddress?: string) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(directory)) throw new Error('Invalid isolated wallet directory.');
  const file = join(homedir(), '.trycove', directory, 'wallet.json');
  const {privateKey} = JSON.parse(await readFile(file, 'utf8'));
  if (typeof privateKey !== 'string' || !/^0x[0-9a-f]{64}$/i.test(privateKey)) throw new Error('Invalid isolated wallet file.');
  const signer = new SignerCkbPrivateKey(client, privateKey);
  if (expectedAddress && await signer.getRecommendedAddress() !== expectedAddress) throw new Error('Isolated wallet address mismatch.');
  return signer;
}

export async function withTrycoveKhie<T>(
  signer: SignerCkbPrivateKey,
  authorize: (transaction: Transaction) => boolean | Promise<boolean>,
  run: (connector: SignerJsonRpc) => Promise<T>,
  relayAddress?:string,
  control?: {
    addressDialTimeout?: number;
    ingressAddress?: string;
    onStage?: (stage: 'provider-reserved' | 'connector-authenticated' | 'paired' | 'connector-authorized') => void;
    onResponse?: (method: string, response: Awaited<ReturnType<import('@ckb-ccc/core').JsonRpcTransport['request']>>) => void | Promise<void>;
  },
): Promise<T> {
  const [{createLibp2p}, {webSockets}, {circuitRelayTransport,circuitRelayServer}, {noise}, {yamux},
    {identify,identifyPush}, {Libp2p}] = await Promise.all([
    import('libp2p'), import('@libp2p/websockets'), import('@libp2p/circuit-relay-v2'),
    import('@chainsafe/libp2p-noise'), import('@chainsafe/libp2p-yamux'), import('@libp2p/identify'), import('@ckb-ccc/libp2p'),
  ]);
  const network = {
    transports: [webSockets(), circuitRelayTransport()],
    connectionEncrypters: [noise()], streamMuxers: [yamux()],
  };
  const relay = relayAddress ? undefined : await createLibp2p({
    ...network, addresses:{listen:['/ip4/127.0.0.1/tcp/0/ws']},
    services:{identify:identify(), circuitRelay:circuitRelayServer()},
  });
  const provider = SignerJsonRpcProviderSession.open({
    getSigner: () => signer, connect: async () => signer,
    getSignerMetadata: () => ({name:'Trycove isolated Pudge qualification'}),
    confirmRequest: async request => request.method === 'connect' ||
      (request.method === 'sign_transaction' && await authorize(Transaction.from(request.transaction))),
  });
  let endpoint = '';
  let failure: Error | undefined;
  const session = KhieSignerSession.open({
    endpointUrl:'http://127.0.0.1/khie-qualification', handler:provider.value.handle,
    onEndpointChange:value => {endpoint = value;}, onError:error => {failure = error;},
  });
  try {
    if (!await session.value.connectRelay(relayAddress ?? String(relay?.getMultiaddrs()[0])) || !endpoint) {
      throw failure ?? new Error('Trycove Khie provider did not advertise a reserved circuit.');
    }
    control?.onStage?.('provider-reserved');
    const connectorNode = await createLibp2p({
      ...network,
      connectionManager: control?.addressDialTimeout ? {addressDialTimeout: control.addressDialTimeout} : undefined,
      services:{
        identify:identify(), identifyPush:identifyPush(),
        pairing:Libp2p.pairingService({protocol:'/nervos-ckb/khie/pairing/0.0.1',pairedPeerTimeoutMs:120_000},() => true),
      },
    });
    try {
      if (control?.ingressAddress) {
        const {multiaddr} = await import('@multiformats/multiaddr');
        const ingress = multiaddr(control.ingressAddress) as unknown as Parameters<typeof connectorNode.dial>[0];
        await connectorNode.dial(ingress,{signal:AbortSignal.timeout(20_000)});
        control.onStage?.('connector-authenticated');
      }
      const targetEndpoint = control?.ingressAddress
        ? await (await import('./relay-test-ingress')).atRelayIngress(endpoint,control.ingressAddress)
        : endpoint;
      const target = await Libp2p.decodePairingEndpoint(targetEndpoint,'provider');
      const paired = await connectorNode.services.pairing.pair(target,{signal:AbortSignal.timeout(Math.max(20_000, control?.addressDialTimeout ?? 0))});
      control?.onStage?.('paired');
      const transport = new Libp2p.JsonRpcTransportLibp2p(connectorNode,paired,{protocol:'/nervos-ckb/khie/json-rpc/0.0.1'});
      const connector = await SignerJsonRpc.new(client,{transport: control?.onResponse ? {
        async request(payload, options) {
          const response = await transport.request(payload, options);
          await control.onResponse?.(payload.method,response);
          return response;
        },
      } : transport});
      await connector.connect();
      control?.onStage?.('connector-authorized');
      return await run(connector);
    } finally {
      await connectorNode.stop();
    }
  } finally {
    await session.dispose();
    await provider.dispose();
    await relay?.stop();
  }
}
