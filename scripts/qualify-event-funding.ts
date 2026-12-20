import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {randomBytes, randomUUID} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {isAbsolute, join} from 'node:path';
import {promisify} from 'node:util';
import {Address, Transaction, type Hex} from '@ckb-ccc/core';
import {eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type {db} from '../lib/db';
import * as schema from '../lib/schema';
import {createGuidedTrialStore} from '../lib/trials/guided-room-store';
import {advancePayout, type PayoutChain} from '../lib/trials/payout-journal';
import {reservePudge} from '../lib/trials/pudge-funding';
import {enforcePudgePayment} from '../lib/trials/pudge-worker-policy';
import {saveTrialDraft, setTrialPackState} from '../lib/trials/trial-packs';
import {listenForPayouts} from './funding-listener';
import {DevnetSigner, FEE, FUNDING, PAYMENT, localClient, readCommit, startDevnet, waitFor} from './private-scenario/devnet';

async function main() {
  const binary = process.argv[2] ?? '';
  const url = new URL(process.env.TRYCOVE_FUNDING_QUALIFY_URL ?? '');
  if (!isAbsolute(binary) || !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' || !/^\/trycove_funding_[a-z0-9]+$/.test(url.pathname) ||
    process.env.DATABASE_URL || process.env.TRYCOVE_MIGRATION_DATABASE_URL) {
    throw new Error('Use a disposable loopback trycove_funding_* database and the absolute CKB binary path.');
  }
  await promisify(execFile)(process.execPath, ['--import', 'tsx', 'scripts/migrate.ts'], {
    env: {...process.env, TRYCOVE_MIGRATION_DATABASE_URL: url.href}, timeout: 180_000, windowsHide: true,
  });
  const directory = await mkdtemp(join(tmpdir(), 'trycove-funding-proof-'));
  const pool = new pg.Pool({connectionString: url.href});
  const database = drizzle(pool, {schema}) as unknown as typeof db;
  const key = () => `0x${randomBytes(32).toString('hex')}` as const;
  const signerKey = key();
  const addressClient = localClient('http://127.0.0.1:1/');
  const [source, recipient, recovery] = await Promise.all([signerKey, key(), key()].map(secret =>
    new DevnetSigner(addressClient, secret).getRecommendedAddressObj()));
  let devnet: Awaited<ReturnType<typeof startDevnet>> | undefined;
  let listener: Promise<void> | undefined;
  let stop = new AbortController();
  try {
    const native = await startDevnet(binary, directory, randomUUID(), source.script, FUNDING);
    devnet = native;
    const {client, rpc, genesis, seed} = native;
    const signer = new DevnetSigner(client, signerKey);
    const id = 'funding-qualification';
    const tester = randomUUID(), poolId = randomUUID();
    const expiresAt = new Date(Date.now() + 600_000);
    await database.insert(schema.appUsers).values({id: tester});
    await database.insert(schema.projects).values({id, name: 'Isolated funding qualification',
      description: 'Private devnet fixture', sourceUrl: 'https://github.com/nervosnetwork/ckb',
      revision: 'fixture', observedAt: new Date(), registryState: 'published'});
    await saveTrialDraft({id, productId: id, description: 'Isolated test funding', prerequisites: [],
      safety: ['Private chain only'], request: {kind: 'builder-declared', text: 'Qualify one reserved payout'},
      application: {name: 'Private funding fixture', url: 'https://example.org', network: 'Private CKB devnet', version: 'fixture'},
      tasks: [{id: 'fund', title: 'Check funds', instructions: 'Inspect indexed evidence', observe: ['Verify the output']}]}, database);
    await setTrialPackState(id, 1, 'published', database);
    await database.insert(schema.pudgePools).values({id: poolId, packId: id, packVersion: 1, address: source.toString(),
      recoveryAddress: recovery.toString(), budgetCkb: 122, allocationCkb: 61, hostedExpiresAt: expiresAt});
    const session = await createGuidedTrialStore(database).createSession(id, true);
    const config = {poolId, expiresAt};
    let submits = 0;
    let submittedHash: Hex | undefined;
    const chain: PayoutChain = {
      address: source.toString(),
      checkNetwork: async () => assert.equal(await rpc<Hex>('get_block_hash', ['0x0']), genesis),
      balance: async () => (await rpc<{status:string}>('get_live_cell', [seed, false])).status === 'live' ? FUNDING : 0n,
      async prepare(target) {
        const lock = (await Address.fromString(target.address, client)).script;
        return signer.signTransaction(Transaction.from({
          inputs: [{previousOutput: {txHash: seed.tx_hash, index: seed.index}}],
          outputs: [{lock, capacity: target.amount}, {lock: source.script, capacity: FUNDING - target.amount - FEE}],
          outputsData: ['0x', '0x'],
        }));
      },
      async validate(payment, target) {
        const address = await Address.fromString(target.address, client);
        await enforcePudgePayment(payment, client, source.script, address.script, target.amount);
      },
      async inspect(hash) {
        const result = await readCommit(rpc, hash);
        if (!result) {
          const pending = await rpc<{tx_status:{status:string}} | null>('get_transaction', [hash]);
          return {status: pending?.tx_status.status ?? 'unknown', confirmations: 0};
        }
        return {status: 'committed', confirmations: Number(BigInt(await rpc<Hex>('get_tip_block_number')) - BigInt(result.height) + 1n)};
      },
      async submit(payment) {
        const [journal] = await database.select().from(schema.pudgeAllocations)
          .where(eq(schema.pudgeAllocations.sessionId, session.sessionId));
        assert(journal.signedPayout, 'Signed bytes must be visible before network submission');
        assert.equal(Transaction.fromBytes(journal.signedPayout).hash(), payment.hash());
        assert.equal(++submits, 1);
        submittedHash = await client.sendTransactionNoCache(payment, 'passthrough');
        throw new Error('Qualification: simulated acknowledgement loss after real submission');
      },
      async verify(hash, target) {
        const result = await readCommit(rpc, hash);
        assert(result);
        const out = result.transaction.outputs[0];
        assert.equal(result.transaction.inputs[0]?.previous_output.tx_hash, seed.tx_hash);
        assert.equal(result.transaction.inputs[0]?.previous_output.index, seed.index);
        assert.equal(out.lock.args, recipient.script.args);
        assert.equal(out.lock.code_hash, recipient.script.codeHash);
        assert.equal(out.lock.hash_type, recipient.script.hashType);
        assert.equal(out.type, null);
        assert.equal(result.transaction.outputs_data[0], '0x');
        assert.equal(BigInt(out.capacity), target.amount);
        assert.equal(target.amount, PAYMENT);
        assert((await chain.inspect(hash)).confirmations >= 6);
      },
    };
    process.env.TRYCOVE_PUDGE_EVENT_WAKEUPS = '1';
    let idle = false, preparedAt = 0, observedError: unknown;
    const options = {connectionString: url.href, onStep: () => advancePayout(config, chain, database), intervalMs: 8000};
    listener = listenForPayouts({...options, signal: stop.signal, onResult(result) {
      if (result.state === 'idle') idle = true;
      if (result.state === 'prepared') preparedAt = Date.now();
    }, onError(error) { observedError = error; stop.abort(); }});
    await waitFor('listener startup scan', async () => idle || observedError ? true : null);
    assert.equal(observedError, undefined);
    const startedAt = Date.now();
    const request = {sessionId: session.sessionId, token: session.accessToken, userId: tester, address: recipient.toString()};
    await reservePudge(request, database, {
      pudgeAddress: async value => (await Address.fromString(value, client)).toString(),
      pudgeBalance: chain.balance,
    });
    await waitFor('submission and simulated acknowledgement loss', async () => observedError ? true : null);
    await listener;
    assert.match(String(observedError), /simulated acknowledgement loss/);
    assert(submittedHash && preparedAt);
    const [pending] = await database.select().from(schema.pudgeAllocations);
    assert.equal(pending.state, 'reserved');
    assert.equal(Transaction.fromBytes(pending.signedPayout!).hash(), submittedHash);
    // Restart without a new notification and after the send window has been revoked.
    await database.update(schema.pudgePools).set({hostedRevokedAt: new Date()}).where(eq(schema.pudgePools.id, poolId));
    stop = new AbortController();
    observedError = undefined;
    listener = listenForPayouts({...options, intervalMs: 800, signal: stop.signal, onError(error) {
      observedError = error; stop.abort();
    }});
    const paid = await waitFor('reconciliation of the original hash', async () => {
      if (observedError) throw observedError;
      const [allocation] = await database.select().from(schema.pudgeAllocations);
      return allocation.state === 'paid' ? allocation : null;
    });
    assert.equal(paid.payoutTx, submittedHash);
    assert.equal(paid.signedPayout, null);
    assert.equal(submits, 1);
    const observation = await chain.inspect(submittedHash);
    console.log(JSON.stringify({genesis, payoutHash: submittedHash, amountShannons: PAYMENT.toString(),
      reservationToJournalMs: preparedAt - startedAt, actualSubmissions: submits, confirmations: observation.confirmations,
      recoveredAfterLostAcknowledgement: true, reconciledAfterRevocation: true}));
  } finally {
    stop.abort();
    await listener;
    await devnet?.close();
    await pool.end();
    await rm(directory, {recursive: true, force: true, maxRetries: 5});
  }
}

main().catch(error => {console.error(error instanceof Error ? error.message : error); process.exitCode = 1;});
