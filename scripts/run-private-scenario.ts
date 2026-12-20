import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {basename, dirname, isAbsolute, join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {SignerCkbPrivateKey, Transaction, type Hex, type Script} from '@ckb-ccc/core';
import {PGlite} from '@electric-sql/pglite';
import {eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/pglite';
import {lockProjectPermission} from '../lib/authorization';
import type {db} from '../lib/db';
import * as schema from '../lib/schema';
import {changeCoordination, coordinatedState, openCoordination} from '../lib/trials/coordinated';
import {createGuidedTrialStore} from '../lib/trials/guided-room-store';
import {issuePlaygroundHandoff, redeemPlaygroundHandoff} from '../lib/trials/playground-handoffs';
import {claimPreparedResource} from '../lib/trials/prepared-resources';
import {registerPreparedResources} from '../lib/trials/register-prepared-resources';
import {saveTrialDraft, setTrialPackState} from '../lib/trials/trial-packs';
import {DevnetSigner, FEE, FUNDING, PAYMENT, SEED, localClient, readCommit, startDevnet, verifyHandoff, waitFor, type OutPoint} from './private-scenario/devnet';

const exec = promisify(execFile);
const packId = 'private-capacity-handoff';
const appId = 'private-capacity-scenario';
const taskId = 'forward-payment';
const digest = (bytes: string) => createHash('sha256').update(bytes).digest('hex');
const log = (message: string) => console.log(message);

export type ScenarioGate =
  | {phase: 'baseline-ready' | 'replay-ready'; genesis: Hex; fundingHash: Hex; delegateLock: Hex; availableShannons: string}
  | {phase: 'baseline-verified'; genesis: Hex; fundingHash: Hex; paymentHash: Hex; reason: string};
type Gate = (event: ScenarioGate) => Promise<void>;

async function readinessReceiver(secret: string) {
  // This local endpoint implements the existing PG04B readiness contract.
  const ready = new Map<string, () => Promise<boolean>>();
  const provisioned = new Map<string, {resourceId: string; launchUrl: string; expiresAt: string}>();
  let provisionCheck: (() => Promise<boolean>) | undefined;
  let origin = '';
  const server = createServer((req, res) => {
    const received = Buffer.from(req.headers.authorization ?? '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (req.method !== 'POST' || !['/__playground/readiness', '/__playground/provision'].includes(req.url ?? '') ||
      received.length !== expected.length || !timingSafeEqual(received, expected)) {
      res.writeHead(404).end();
      return;
    }
    void (async () => {
      let bytes = '';
      for await (const chunk of req) {
        bytes += chunk;
        if (bytes.length > 1024) { res.writeHead(413).end(); return; }
      }
      const request = JSON.parse(bytes);
      if (req.url === '/__playground/provision') {
        if (request.applicationId !== appId || request.packId !== packId ||
          !Number.isInteger(request.packVersion) || !/^[A-Za-z0-9_-]{43}$/.test(request.idempotencyKey ?? '') ||
          request.minutes !== 10 || !provisionCheck) { res.writeHead(404).end(); return; }
        let identity = provisioned.get(request.idempotencyKey);
        if (!identity) {
          const check = provisionCheck;
          if (!await check()) { res.writeHead(503).end(); return; }
          // A retry can arrive while the first readiness check is still running.
          identity = provisioned.get(request.idempotencyKey);
          if (!identity) {
            if (provisioned.size >= 2) { res.writeHead(429).end(); return; }
            const resourceId = randomUUID();
            identity = {resourceId, launchUrl: origin, expiresAt: new Date(Date.now() + 600_000).toISOString()};
            provisioned.set(request.idempotencyKey, identity);
            ready.set(resourceId, check);
          }
        }
        res.writeHead(200, {'content-type': 'application/json', 'cache-control': 'no-store'}).end(JSON.stringify(identity));
        return;
      }
      const check = ready.get(request.resourceId);
      if (request.applicationId !== appId || !check || !await check()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {'content-type': 'application/json', 'cache-control': 'no-store'})
        .end(JSON.stringify({ready: true, applicationId: appId, resourceId: request.resourceId}));
    })().catch(() => res.writeHead(503).end());
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}`;
  return {ready, origin, provision(check: () => Promise<boolean>) { provisionCheck = check; },
    clear() { provisionCheck = undefined; ready.clear(); provisioned.clear(); }, close: () => server.close()};
}

type Database = typeof db;
type Receiver = Awaited<ReturnType<typeof readinessReceiver>>;

async function preparedRole(database: Database, receiver: Receiver, secret: string, session: {sessionId: string; accessToken: string}) {
  const {sessionId, accessToken} = session;
  const assignment = await claimPreparedResource(sessionId, packId, accessToken, database);
  assert(assignment?.retired && assignment.expiresAt);
  const resume = await claimPreparedResource(sessionId, packId, accessToken, database);
  assert.equal(resume?.id, assignment.id, 'Resume must keep the same allocation.');
  const ticket = await issuePlaygroundHandoff(sessionId, packId, accessToken, receiver.origin, database, appId);
  assert(ticket, 'Prepared access did not issue a ticket.');
  assert.equal(await redeemPlaygroundHandoff(ticket.token, receiver.origin, 'wrong credential', secret, database, appId), null);
  const grant = await redeemPlaygroundHandoff(ticket.token, receiver.origin, secret, secret, database, appId);
  assert.equal(grant?.resourceId, assignment.id);
  assert.equal(await redeemPlaygroundHandoff(ticket.token, receiver.origin, secret, secret, database, appId), null);
  assert(grant && grant.expiresAt > new Date());
  return grant;
}

function buildTransaction(input: OutPoint, outputs: {lock: Script; capacity: bigint}[]) {
  return Transaction.from({
    inputs: [{previousOutput: {txHash: input.tx_hash, index: input.index}}],
    outputs,
    outputsData: outputs.map(() => '0x'),
  });
}

async function runVersion(input: {
  database: Database; receiver: Receiver; secret: string; actors: [string, string];
  binary: string; outputDirectory: string; replay: boolean; previous?: {genesis: Hex; fundingHash: Hex};
  gate?: Gate;
}) {
  const {database, receiver, secret, actors, binary, outputDirectory, replay, previous} = input;
  const strategy = replay ? 'reserve-fee-from-change' : 'overallocate-change';
  const chainDirectory = await mkdtemp(join(tmpdir(), 'trycove-scenario-'));
  let chain: Awaited<ReturnType<typeof startDevnet>> | undefined;
  const leaseId = randomUUID();
  const actorKeys = [0, 1, 2].map(() => `0x${randomBytes(32).toString('hex')}` as const);
  const addressClient = localClient('http://127.0.0.1:1/');
  const locks = await Promise.all(actorKeys.map(async key =>
    (await new SignerCkbPrivateKey(addressClient, key).getRecommendedAddressObj()).script));
  const [sponsor, delegate, payee] = locks;
  assert.equal(new Set(locks.map(lock => lock.args)).size, 3);
  try {
    const native = await startDevnet(binary, chainDirectory, leaseId, sponsor);
    chain = native;
    const {rpc, genesis, seed, client} = native;
    if (previous) {
      assert.notEqual(genesis, previous.genesis);
      assert.equal(await readCommit(rpc, previous.fundingHash), null, 'Reset chain must exclude the prior funding transaction.');
    }
    const chainReady = async () => await rpc<Hex>('get_block_hash', ['0x0']) === genesis &&
      (await rpc<{status:string}>('get_live_cell', [seed, false])).status === 'live';

    const expected = 'The sponsor funds the delegate. The delegate forwards 61 CKB, retains change and pays the configured fee.';
    const pack = await saveTrialDraft({
      id: packId, productId: packId, description: 'Private CKB capacity handoff and fee accounting replay.',
      application: {name: 'CKB capacity handoff', url: receiver.origin, version: strategy, network: 'Private CKB devnet'},
      request: {kind: 'builder-declared', text: 'Can the delegate forward the funded payment while preserving sufficient change and paying the fee?'},
      tasks: [{id: taskId, title: 'Forward the prepared payment', instructions: 'Sponsor the delegate and forward 61 CKB to the recipient.',
        observe: ['Inspect the committed outputs or the node rejection.'], expected}],
      safety: ['Use the disposable loopback CKB devnet and prepared fixture only.'],
      prerequisites: ['A prepared local identity for each role.'],
      preparedResource: {description: 'Single-use CKB devnet role access', allocationMinutes: 10, applicationId: appId},
    }, database, (tx, productId) => lockProjectPermission(tx, actors[0], productId, 'edit'),
    {mode: replay ? 'edit' : 'create', requestContext: 'product-workspace'});
    const version = pack.latestVersion;
    await setTrialPackState(packId, version, 'published', database,
      (tx, productId) => lockProjectPermission(tx, actors[0], productId, 'publish'));
    if (input.gate) {
      receiver.provision(chainReady);
    } else {
      const resources = [randomUUID(), randomUUID()];
      for (const resource of resources) receiver.ready.set(resource, chainReady);
      const registration = await registerPreparedResources({userId: actors[0], projectId: packId, packId,
        packVersion: version, applicationId: appId, enableVerified: true,
        resources: resources.map((id, index) => ({id, label: `Scenario access ${index + 1}`, kind: 'identity', launchUrl: receiver.origin}))}, database);
      assert.equal(registration.ready, 2);
    }

    const store = createGuidedTrialStore(database);
    const sessions = [await store.createSession(packId, true), await store.createSession(packId, true)] as const;
    const grants = [await preparedRole(database, receiver, secret, sessions[0]),
      await preparedRole(database, receiver, secret, sessions[1])];
    assert.notEqual(grants[0].resourceId, grants[1].resourceId);
    const getSigner = (role: 0 | 1) => {
      if (grants[role].expiresAt <= new Date() || !receiver.ready.has(grants[role].resourceId)) {
        throw new Error('Prepared role access expired.');
      }
      return new DevnetSigner(client, actorKeys[role]);
    };
    const coordinationId = await openCoordination(actors[0], packId, packId, 'paired-check', undefined, database);
    for (const role of [0, 1] as const) {
      await changeCoordination(coordinationId, actors[role], {kind: 'join', role}, database);
      await changeCoordination(coordinationId, actors[role], {kind: 'ready', role}, database);
    }
    const [coordination] = await database.select().from(schema.coordinatedTrials)
      .where(eq(schema.coordinatedTrials.id, coordinationId));
    const {releaseAt} = coordinatedState.parse(coordination.state);
    assert.equal(coordination.packVersion, version);
    assert(releaseAt);
    log(`v${version}: two prepared identities ready. Waiting for the TC-05 start.`);
    await delay(Math.max(0, releaseAt - Date.now()));
    assert.equal(await rpc<Hex>('get_block_hash', ['0x0']), genesis, 'Write endpoint changed.');

    const funding = buildTransaction(seed, [{lock: delegate, capacity: FUNDING},
      {lock: sponsor, capacity: SEED - FUNDING - FEE}]);
    const fundingSigner = getSigner(0);
    const fundingHash = await client.sendTransactionNoCache(await fundingSigner.signTransaction(funding), 'passthrough');
    await waitFor('first role funding', () => readCommit(rpc, fundingHash));
    log(`v${version}: sponsor transaction committed.`);
    await input.gate?.({phase: replay ? 'replay-ready' : 'baseline-ready', genesis,
      fundingHash, delegateLock: delegate.args, availableShannons: FUNDING.toString()});

    const retain = replay ? FUNDING - PAYMENT - FEE : FUNDING - PAYMENT + 1n;
    const payment = buildTransaction({tx_hash: fundingHash, index: '0x0'},
      [{lock: payee, capacity: PAYMENT}, {lock: delegate, capacity: retain}]);
    const signed = await getSigner(1).signTransaction(payment);
    const paymentHash = signed.hash();
    let rejection: string | undefined;
    try {
      const sent = await client.sendTransactionNoCache(signed, 'passthrough');
      assert.equal(sent, paymentHash);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const overallocated = signed.outputs.reduce((total, output) => total + output.capacity, 0n) === FUNDING + 1n;
      if (replay || !overallocated || !message.includes('PoolRejectedMalformedTransaction: Malformed Overflow transaction')) {
        throw error;
      }
      rejection = message.slice(0, 700);
    }
    assert.equal(Boolean(rejection), !replay, 'Unexpected node acceptance result.');
    if (replay) await waitFor('second role payment', () => readCommit(rpc, paymentHash));
    // The verifier consumes only a raw read-only RPC interface and expected locks/amounts.
    const verification = await verifyHandoff({rpc, genesis, seed, fundingHash, paymentHash,
      rejected: Boolean(rejection), delegate, recipient: payee});
    if (replay) {
      await assert.rejects(verifyHandoff({rpc, genesis, seed, fundingHash, paymentHash,
        rejected: false, delegate, recipient: sponsor}), /expected recipient/);
    }
    log(`v${version}: ${replay ? 'payment committed and verified' : 'node rejected excess capacity and deposit remains live'}.`);

    const receipts = [];
    for (const role of [0, 1] as const) {
      const session = sessions[role];
      const hash = role === 0 ? fundingHash : paymentHash;
      const status = role === 1 && rejection ? 'failed' : 'completed';
      const outcome = role === 0 ? 'Scripted sponsor funded the delegate.' :
        rejection ? 'Scripted delegate hit a capacity rejection.' : 'Scripted delegate forwarded 61 CKB.';
      await changeCoordination(coordinationId, actors[role], {kind: 'record', role, outcome, hash}, database);
      assert((await store.recordStep({...session, packId, taskId, status, note: outcome + ' Transaction: ' + hash,
        failureEvidence: role === 1 ? rejection : undefined})).ok);
      assert((await store.finishSession(session)).ok);
      const saved = await store.loadSession(session.sessionId, session.accessToken);
      assert(saved?.receiptIntact && saved.latestReceipt);
      assert.equal(saved.session.definitionVersion, String(version));
      assert.equal(await store.loadSession(session.sessionId, sessions[1 - role].accessToken), null);
      const {receipt, receiptSha256} = saved.latestReceipt;
      const receiptFile = `v${version}-role-${role + 1}.json`;
      await writeFile(join(outputDirectory, receiptFile), receipt, {flag: 'wx', mode: 0o600});
      receipts.push({file: receiptFile, sha256: receiptSha256, sessionId: session.sessionId,
        definitionSha256: saved.session.definitionSha256, outcome: status});
    }
    const [finished] = await database.select().from(schema.coordinatedTrials)
      .where(eq(schema.coordinatedTrials.id, coordinationId));
    const roles = coordinatedState.parse(finished.state).roles;
    assert.equal(roles[0]?.hash, fundingHash);
    assert.equal(roles[1]?.hash, paymentHash);
    receiver.clear();
    return {version, strategy, leaseId, genesis, seed, coordinationId, releaseAt: new Date(releaseAt).toISOString(),
      actorKind: 'scripted', locks: {sponsor: sponsor.args, delegate: delegate.args, recipient: payee.args},
      fundingHash, paymentHash, rejection, verification, receipts,
      wrongRecipientRejected: replay ? true : undefined,
      resetExcludedPreviousFunding: previous ? true : undefined};
  } finally {
    receiver.clear();
    try {
      await chain?.close();
      for (const file of ['run.log', 'miner.log']) {
        await copyFile(join(chainDirectory, file), join(outputDirectory, `${strategy}-${file}`)).catch(error => {
          if (error.code !== 'ENOENT') throw error;
        });
      }
    } finally {
      if (dirname(chainDirectory) === resolve(tmpdir()) && basename(chainDirectory).startsWith('trycove-scenario-')) {
        await rm(chainDirectory, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
      }
    }
  }
}

export async function runPrivateScenario(binary: string, gate?: Gate) {
  if (!isAbsolute(binary)) {
    throw new Error('Usage: pnpm scenario:private <absolute path to the CKB 0.210.0 executable>');
  }
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL || process.env.NETLIFY ||
    process.env.DATABASE_URL || process.env.TRYCOVE_MIGRATION_DATABASE_URL) {
    throw new Error('Run this operator command locally without a database connection string.');
  }
  const {stdout} = await exec(binary, ['--version'], {windowsHide: true, timeout: 5_000});
  const runtime = stdout.trim();
  if (!/^ckb 0\.210\.0\b/.test(runtime)) throw new Error('Use CKB 0.210.0 for this reviewed fixture.');
  const base = resolve('.data/private-scenarios');
  await mkdir(base, {recursive: true});
  const outputDirectory = await mkdtemp(join(base, 'handoff-'));
  const databasePath = join(outputDirectory, 'database');
  log(`Private output: ${outputDirectory}`);
  await exec(process.execPath, ['--import', 'tsx', 'scripts/migrate.ts'], {
    env: {...process.env, TRYCOVE_PGLITE_PATH: databasePath}, windowsHide: true, timeout: 180_000,
  });
  const pg = new PGlite(databasePath);
  const database = drizzle(pg, {schema}) as unknown as Database;
  const secret = randomBytes(32).toString('base64url');
  const receiver = await readinessReceiver(secret);
  try {
    process.env.TRYCOVE_PLAYGROUND_LOCAL = '1';
    process.env.TRYCOVE_PLAYGROUND_APPLICATIONS = JSON.stringify({[appId]: {origin: receiver.origin, secret,
      provisionPacks: gate ? [packId] : []}});
    const actors: [string, string] = [randomUUID(), randomUUID()];
    await database.insert(schema.appUsers).values(actors.map(id => ({id})));
    await database.insert(schema.projects).values({id: packId, name: 'CKB capacity handoff', description: 'Private scenario fixture',
      sourceUrl: 'https://github.com/nervosnetwork/ckb', revision: runtime, observedAt: new Date(), registryState: 'published'});
    await database.insert(schema.projectMemberships).values({projectId: packId, userId: actors[0], role: 'owner'});
    const common = {database, receiver, secret, actors, binary, outputDirectory, gate};
    const baseline = await runVersion({...common, replay: false});
    await gate?.({phase: 'baseline-verified', genesis: baseline.genesis,
      fundingHash: baseline.fundingHash, paymentHash: baseline.paymentHash, reason: baseline.rejection ?? ''});
    log('Reset complete. Replaying against a new genesis with the fee fix.');
    const replay = await runVersion({...common, replay: true, previous: baseline});
    assert.equal(replay.version, baseline.version + 1);
    for (const {file, sha256, sessionId} of [...baseline.receipts, ...replay.receipts]) {
      assert.equal(digest(await readFile(join(outputDirectory, file), 'utf8')), sha256);
      const rows = await database.select().from(schema.guidedTrialReceipts)
        .where(eq(schema.guidedTrialReceipts.sessionId, sessionId));
      assert(rows.some(row => row.receiptSha256 === sha256 && digest(row.receipt) === sha256));
    }
    const comparison = JSON.stringify({
      schema: 'trycove-private-scenario-comparison/1', scenario: packId, runtime, createdAt: new Date().toISOString(),
      fixture: {sponsorShannons: SEED.toString(), fundingShannons: FUNDING.toString(),
        paymentShannons: PAYMENT.toString(), feeShannons: FEE.toString()},
      baseline, replay,
    }, null, 2) + '\n';
    const file = join(outputDirectory, 'comparison.json');
    await writeFile(file, comparison, {flag: 'wx', mode: 0o600});
    await writeFile(file + '.sha256', digest(comparison) + '\n', {flag: 'wx', mode: 0o600});
    log(`Replay verified. Comparison: ${file}`);
    return {comparison, sha256: digest(comparison), baseline, replay};
  } finally {
    receiver.close();
    await pg.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  runPrivateScenario(process.argv[2] ?? '').catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
