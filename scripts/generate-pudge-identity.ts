import { randomBytes } from 'node:crypto';
import { chmod, mkdir, open, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { ClientPublicTestnet, SignerCkbPrivateKey } from '@ckb-ccc/core';

const output = resolve(process.argv[2] ?? `${process.env.USERPROFILE ?? process.env.HOME}/.trycove/phase1-pudge/wallet.json`);
const requiredCkb = 62;

async function main() {
  await mkdir(dirname(output), { recursive: true });
  const handle = await open(output, 'wx');
  try {
    const privateKey = `0x${randomBytes(32).toString('hex')}`;
    const signer = new SignerCkbPrivateKey(new ClientPublicTestnet(), privateKey);
    const address = await signer.getRecommendedAddress();
    await handle.writeFile(`${JSON.stringify({ privateKey }, null, 2)}\n`, 'utf8');
    await handle.chmod(0o600);
    console.log(JSON.stringify({ address, requiredCkb, output }));
  } finally {
    await handle.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Wallet generation failed.');
  process.exitCode = 1;
});
