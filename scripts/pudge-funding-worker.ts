import {readFile} from 'node:fs/promises';
import {Address, ClientPublicTestnet, SignerCkbPrivateKey, Transaction} from '@ckb-ccc/core';
import {z} from 'zod';
import {advancePayout, type PayoutChain} from '../lib/trials/payout-journal';
import {checkPudge, inspectPudgeTransaction, PUDGE_RPC_URL, pudgeBalance, verifyPudgeTransfer} from '../lib/trials/pudge-chain';
import {enforcePudgePayment} from '../lib/trials/pudge-worker-policy';
import {listenForPayouts} from './funding-listener';

const configSchema = z.object({poolId:z.uuid(), expiresAt:z.iso.datetime().transform(value=>new Date(value)),
  signerKeyFile:z.string().min(1)});

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if ((!databaseUrl && process.env.TRYCOVE_RECOVERY_LOCAL_FIXTURE!=='1') || !process.argv[2])
    throw new Error('Set DATABASE_URL and supply the worker configuration path.');
  if (process.argv.length > 4 || (process.argv[3] && process.argv[3] !== '--listen')) {
    throw new Error('The only optional funding worker argument is --listen.');
  }
  const config = configSchema.parse(JSON.parse(await readFile(process.argv[2], 'utf8')));
  const key = (await readFile(config.signerKeyFile, 'utf8')).trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error('Invalid local Pudge signer file.');
  const client = new ClientPublicTestnet({url: PUDGE_RPC_URL, fallbacks: []});
  const signer = new SignerCkbPrivateKey(client, key);
  const source = await signer.getRecommendedAddressObj();
  const address = source.toString();
  const chain: PayoutChain = {
    address,
    checkNetwork: checkPudge,
    balance: () => pudgeBalance(address),
    async prepare(target) {
      const recipient = await Address.fromString(target.address, client);
      const payment = Transaction.from({});
      payment.addOutput({lock: recipient.script, capacity: target.amount});
      await payment.completeInputsByCapacity(signer);
      await payment.completeFeeBy(signer, 2000n);
      return signer.signTransaction(payment);
    },
    async validate(payment, target) {
      const recipient = await Address.fromString(target.address, client);
      await enforcePudgePayment(payment, client, source.script, recipient.script, target.amount);
    },
    inspect: inspectPudgeTransaction,
    submit: payment => client.sendTransaction(payment),
    verify: (hash, target) => verifyPudgeTransfer({hash,index:0,from:address,to:target.address,
      after:target.reservedAt,amount:target.amount}),
  };
  const onStep = () => advancePayout(config, chain);
  const report = (result: Awaited<ReturnType<typeof onStep>>) => {
    if (result.state !== 'idle') console.log('Pudge payout', result.state, result.hash ?? '');
  };

  if (process.argv[3] !== '--listen') {
    report(await onStep());
    return;
  }
  if(!databaseUrl)throw new Error('Listening requires PostgreSQL.');
  const writer = new URL(databaseUrl);
  const listener = new URL(process.env.TRYCOVE_PUDGE_LISTEN_URL ?? '');
  if (!process.env.TRYCOVE_PUDGE_LISTEN_URL || listener.hostname.includes('-pooler.') ||
    listener.hostname !== writer.hostname.replace('-pooler.', '.') ||
    listener.pathname !== writer.pathname || listener.username !== writer.username) {
    throw new Error('Use a direct listener connection for the same scoped database role.');
  }
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  process.once('SIGTERM', () => controller.abort());
  await listenForPayouts({connectionString: listener.href, onStep, intervalMs: 3000, signal: controller.signal,
    onResult: result => { if (result.state !== 'waiting') report(result); },
    onError: error => console.error(error instanceof Error ? error.message : 'Pudge worker step failed.')});
}

main().then(() => process.exit(0)).catch(error => {
  console.error(error instanceof Error ? error.message : 'Pudge worker failed.');
  process.exit(1);
});
