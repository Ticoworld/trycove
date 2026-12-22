import {pudgePreparationTotal,type GuidedTrialDefinition} from '../../../../lib/trials/room-definitions';
import {DeviceHint} from './device-hint';

const wallets = {
  none:'No wallet required',
  'browser-extension':'Browser extension wallet',
  'mobile-wallet':'Mobile wallet',
  'provider-identity':'Managed test identity',
};

export function TrialReadiness({readiness,preparedWallet=false}:{readiness:NonNullable<GuidedTrialDefinition['readiness']>;preparedWallet?:boolean}) {
  return <>
    <dl>
      <dt>Is it up?</dt><dd>{readiness.availability==='available'?'Yes':readiness.availability==='intermittent'?'Sometimes':'Not right now'}, says the builder</dd>
      <dt>Works on</dt><dd>{readiness.devices.map(device=>device==='desktop'?'Desktop':'Mobile').join(' and ')}</dd>
      <dt>Wallet</dt><dd>{preparedWallet?'Trycove provides a funded test wallet':wallets[readiness.wallet]}{!preparedWallet&&readiness.walletName&&` · ${readiness.walletName}`}</dd>
    </dl>
    <DeviceHint devices={readiness.devices}/>
    {preparedWallet&&<p>Keep this tab open while you pair the app and approve the payment.</p>}
    {readiness.pudge&&!preparedWallet&&<p>Use the Pudge testnet and a <code>ckt1</code> address.
      {' '}<a href="https://faucet.nervos.org/" target="_blank" rel="noreferrer">Get free test CKB</a></p>}
    {readiness.pudge&&!preparedWallet&&readiness.pudgePreparation&&<div>
      <h3>Prepare your wallet</h3>
      <p>About {pudgePreparationTotal(readiness.pudgePreparation)} CKB, the builder estimates.</p>
      <ul><li>{readiness.pudgePreparation.spendCkb} CKB for the transaction</li>
        <li>{readiness.pudgePreparation.reserveCkb} CKB to retain or lock</li>
        <li>{readiness.pudgePreparation.feeCkb} CKB for fees</li></ul>
            {readiness.pudgePreparation.instructions&&<p>{readiness.pudgePreparation.instructions}</p>}
    </div>}
    {readiness.wallet==='browser-extension'&&<p>Use a browser that has the wallet installed.</p>}
    {readiness.wallet==='provider-identity'&&<p>We check for a free test identity when you start.</p>}
  </>;
}
