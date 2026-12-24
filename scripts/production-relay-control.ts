import {ClientPublicTestnet, SignerCkbPrivateKey, SignerJsonRpcProviderSession, hexFrom} from '@ckb-ccc/core';
import {KhieSignerSession} from '../lib/trials/khie-signer-session';

const relay = '/dns4/trycove-khie-vercel-lab.vercel.app/tcp/443/wss/p2p/12D3KooWG692SfJmEeZK9yCHUusEVoXERpAfvsie3DhDJCzC625R';
const witness = document.createElement('div');
witness.hidden = true;
witness.id = 'trycove-relay-probe';
document.body.append(witness);

const key = hexFrom(crypto.getRandomValues(new Uint8Array(32)));
const signer = new SignerCkbPrivateKey(new ClientPublicTestnet(), key);
const provider = SignerJsonRpcProviderSession.open({
  getSigner: () => signer,
  connect: async () => signer,
  confirmRequest: async request => request.method === 'connect',
  getSignerMetadata: () => ({name: 'Trycove production relay smoke control'}),
});
const allowed = new Set(['connect', 'get_identity', 'get_internal_address', 'get_addresses', 'get_account', 'get_signer_info']);
const session = KhieSignerSession.open({
  endpointUrl: location.href,
  handler: (payload: {method?: string}) => {
    if (!payload.method || !allowed.has(payload.method)) return {error: {code: -32601, message: 'Read-only control'}};
    return provider.value.handle(payload as never);
  },
  onEndpointChange: endpoint => {witness.dataset.pairing = endpoint;},
  onPaired: () => {witness.dataset.paired = 'yes';},
  onError: () => {witness.dataset.transportError = 'yes';},
});
void session.value.connectRelay(relay);
