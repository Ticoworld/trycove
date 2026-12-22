import { randomBytes } from 'node:crypto';
import { SignerCkbPrivateKey } from '@ckb-ccc/core';
import { client, withTrycoveKhie } from './qualification-khie';

async function main() {
  const address = process.env.TRYCOVE_KHIE_RELAY_ADDRESS;
  if (!address) throw new Error('Set the authenticated relay multiaddress.');
  const sessions = Number(process.env.TRYCOVE_KHIE_LAB_SESSIONS ?? '2');
  if (!Number.isInteger(sessions) || sessions < 1 || sessions > 3) {
    throw new Error('Use one to three concurrent sessions for the lab.');
  }
  const holdSeconds = Number(process.env.TRYCOVE_KHIE_LAB_HOLD_SECONDS ?? '0');
  if (!Number.isInteger(holdSeconds) || holdSeconds < 0 || holdSeconds > 360) {
    throw new Error('Use a lab hold between 0 and 360 seconds.');
  }
  const addressDialTimeout = Number(process.env.TRYCOVE_KHIE_LAB_ADDRESS_DIAL_MS ?? '0');
  if (!Number.isInteger(addressDialTimeout) || addressDialTimeout < 0 || addressDialTimeout > 30_000) {
    throw new Error('Use the default dial timeout or an experimental value up to 30 seconds.');
  }
  const start = performance.now();
  const trials = await Promise.allSettled(Array.from({ length: sessions }, async (_, index) => {
    const signer = new SignerCkbPrivateKey(client, '0x' + randomBytes(32).toString('hex'));
    const expected = await signer.getIdentity();
    let dropped=false;
    await withTrycoveKhie(signer, () => false, async connector => {
      if (await connector.getIdentity() !== expected) throw new Error('Paired identity mismatch.');
      console.log(JSON.stringify({ stage: 'paired', session: index + 1, elapsedMs: Math.round(performance.now() - start) }));
      for (let elapsed = 0; elapsed < holdSeconds;) {
        const interval = Math.min(holdSeconds - elapsed, 90);
        await new Promise(resolve => setTimeout(resolve, interval * 1000));
        elapsed += interval;
        const readIdentity = connector.buildSender('get_identity', []);
        let freshIdentity: unknown;
        try {
          freshIdentity = await readIdentity();
        } catch (error) {
          if (process.env.TRYCOVE_KHIE_LAB_RETRY_IDENTITY !== '1') throw error;
          // A distinct read-only request can confirm that the pairing resumed.
          // Never replay an authorization, signature, or transaction request.
          console.log(JSON.stringify({ stage: 'identity-read-interrupted', session: index + 1, message: String(error) }));
          freshIdentity = await readIdentity();
        }
        if (freshIdentity !== expected) {
          throw new Error('Identity changed after holding the connection.');
        }
        console.log(JSON.stringify({ stage: 'paired-after-hold', session: index + 1, holdSeconds: elapsed }));
      }
    }, address, {
      addressDialTimeout: addressDialTimeout || undefined,
      ingressAddress: process.env.TRYCOVE_KHIE_LAB_CONNECTOR_INGRESS,
      onStage(stage) {
        console.log(JSON.stringify({stage:`khie-${stage}`,session:index+1,elapsedMs:Math.round(performance.now()-start)}));
      },
      onResponse(method,response) {
        if(process.env.TRYCOVE_KHIE_LAB_DROP_IDENTITY_RESULT!=='1')return;
        if(!dropped&&method==='get_identity'&&!response.error){
          dropped=true;
          throw new Error('Simulated lost identity response');
        }
        if(method==='get_identity'||method==='get_result')
          console.log(JSON.stringify({stage:'identity-wire-response',session:index+1,method,errorCode:response.error?.code}));
      },
    });
  }));
  for (const trial of trials) if (trial.status === 'rejected') {
    console.error(trial.reason);
    process.exitCode = 1;
  }
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
