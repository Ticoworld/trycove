import {pudgePreparationTotal,type GuidedTrialDefinition} from '../../../../lib/trials/room-definitions';
import {DeviceHint} from './device-hint';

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
    <DeviceHint devices={readiness.devices}/>
    {readiness.pudge&&<p>Use the Pudge testnet and a <code>ckt1</code> receiving address.
      {' '}<a href="https://faucet.nervos.org/" target="_blank" rel="noreferrer">Open the official Pudge faucet</a></p>}
    {readiness.pudge&&readiness.pudgePreparation&&<div>
      <h3>Prepare your wallet</h3>
      <p>Builder estimate for this application · {pudgePreparationTotal(readiness.pudgePreparation)} CKB</p>
      <ul><li>{readiness.pudgePreparation.spendCkb} CKB for the transaction</li>
        <li>{readiness.pudgePreparation.reserveCkb} CKB to retain or lock</li>
        <li>{readiness.pudgePreparation.feeCkb} CKB for fees</li></ul>
      <p>Check your Pudge balance, then obtain any shortfall from the faucet or the builder’s funding option when available. Keep the required capacity in your wallet.</p>
      {readiness.pudgePreparation.instructions&&<p>{readiness.pudgePreparation.instructions}</p>}
    </div>}
    {readiness.wallet==='browser-extension'&&<p>Open the app in a browser with the required extension installed.</p>}
    {readiness.wallet==='provider-identity'&&<p>Start the trial to check availability of the managed identity.</p>}
  </section>;
}
