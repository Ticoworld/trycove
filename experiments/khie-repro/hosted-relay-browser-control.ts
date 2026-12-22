import { randomBytes } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { SignerCkbPrivateKey, SignerJsonRpcProviderSession } from '@ckb-ccc/core';
import { KhieSignerSession } from '../../lib/trials/khie-signer-session';
import { client } from './qualification-khie';

async function main() {
  const relay = process.env.TRYCOVE_KHIE_RELAY_ADDRESS;
  const ingress = process.env.TRYCOVE_KHIE_LAB_CONNECTOR_INGRESS;
  if (!relay) throw new Error('Set the authenticated relay multiaddress.');
  const signer = new SignerCkbPrivateKey(client, '0x' + randomBytes(32).toString('hex'));
  const provider = SignerJsonRpcProviderSession.open({
    getSigner: () => signer,
    connect: async () => signer,
    confirmRequest: async request => request.method === 'connect',
    getSignerMetadata: () => ({ name: 'Disposable Trycove control' }),
  });
  let pairing: Promise<void> | undefined;
  const session = KhieSignerSession.open({
    endpointUrl: 'https://app.ckbccc.com/',
    handler: provider.value.handle,
    onEndpointChange: endpoint => {
      if (endpoint && !pairing) {
        pairing = (async () => {
          const address = ingress ? await (await import('./relay-test-ingress')).atRelayIngress(endpoint,ingress) : endpoint;
          console.log(JSON.stringify({ endpoint: address }));
        })();
        void pairing.catch(() => {});
      }
    },
    onPaired: () => console.log(JSON.stringify({ stage: 'ccc-browser-paired' })),
    onError: error => console.error(error.message),
  });
  try {
    if (!await session.value.connectRelay(relay)) throw new Error('Could not reserve with the hosted relay.');
    await pairing;
    console.log(JSON.stringify({ wallet: await signer.getRecommendedAddress() }));
    await setTimeout(180_000);
  } finally {
    await session.dispose();
    await provider.dispose();
  }
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
