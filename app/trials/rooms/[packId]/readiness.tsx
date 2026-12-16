import type {GuidedTrialDefinition} from '../../../../lib/trials/room-definitions';

const wallets = {
  none:'No wallet required',
  'browser-extension':'Browser extension wallet',
  'mobile-wallet':'Mobile wallet',
  'provider-identity':'Managed test identity',
};

export function TrialReadiness({readiness}:{readiness:NonNullable<GuidedTrialDefinition['readiness']>}) {
  return <section className="trial-public-request">
    <h2>Before you start</h2>
    <dl>
      <dt>Application availability</dt><dd>{readiness.availability} · Builder reported</dd>
      <dt>Supported devices</dt><dd>{readiness.devices.map(device=>device==='desktop'?'Desktop':'Mobile').join(' and ')}</dd>
      <dt>Wallet</dt><dd>{wallets[readiness.wallet]}{readiness.walletName&&` · ${readiness.walletName}`}</dd>
    </dl>
    {readiness.pudge&&<p>Use the Pudge testnet and a <code>ckt1</code> receiving address.
      {' '}<a href="https://faucet.nervos.org/" target="_blank" rel="noreferrer">Open the official Pudge faucet</a></p>}
    {readiness.wallet==='browser-extension'&&<p>Open the app in a browser with the required extension installed.</p>}
    {readiness.wallet==='provider-identity'&&<p>Start the trial to check availability of the managed identity.</p>}
  </section>;
}
