'use client';

import { ccc } from '@ckb-ccc/connector-react';
import { ClientPublicTestnet } from '@ckb-ccc/core';

const testnet = new ClientPublicTestnet();

/** CCC's wallet and Khie connector stay entirely in the browser. */
export function CkbConnectorProvider({ children }: { children: React.ReactNode }) {
  return <ccc.Provider name="Trycove" defaultClient={testnet} signerFilter={async (signerInfo) => signerInfo.signer.type === ccc.SignerType.CKB}>{children}</ccc.Provider>;
}

export function CkbConnectButton() {
  const { open, disconnect, signerInfo, wallet } = ccc.useCcc();
  return signerInfo ? <button type="button" className="studio-secondary" onClick={disconnect}>Disconnect {wallet?.name ?? 'wallet'}</button> : <button type="button" className="studio-secondary" onClick={open}>Connect CKB wallet</button>;
}
