import {randomBytes, timingSafeEqual} from 'node:crypto';
import {fork} from 'node:child_process';
import {createServer, type ServerResponse} from 'node:http';
import {isAbsolute, resolve} from 'node:path';
import type {runPrivateScenario, ScenarioGate} from './run-private-scenario';
import {scenarioWorkerConfig, type ScenarioState} from '../lib/trials/scenario-preview';
import {fiberHostConfig, runFiber} from './fiber-scenario/host';
import {createCkbWorkbench} from './private-scenario/ckb-workbench';

const config = scenarioWorkerConfig();
const binary = process.argv[2];
if (!config || !binary || !isAbsolute(binary) || process.env.DATABASE_URL || process.env.TRYCOVE_MIGRATION_DATABASE_URL) {
  throw new Error('Start the private worker with the preview URL, shared secret, and an absolute CKB binary path. Clear database connection variables.');
}
const expected = Buffer.from(`Bearer ${config.secret}`);
const lifetime = 20 * 60_000;
const capacity = Number(process.env.TRYCOVE_SCENARIO_WORKSPACES ?? 2);
if (!Number.isInteger(capacity) || capacity < 1 || capacity > 32) throw new Error('Set workspace capacity from 1 to 32.');
type Run = {
  owner: string; state: ScenarioState; active: boolean; expiresAt: number;
  proceed?: () => void; comparison?: string;
};
const runs = new Map<string, Run>();
const activeRuns = () => [...runs.values()].filter(run => run.active).length;
const workbench = createCkbWorkbench(binary,capacity,activeRuns,config.secret);

function send(response: ServerResponse, code: number, value: unknown) {
  response.writeHead(code, {'content-type': 'application/json', 'cache-control': 'no-store'});
  response.end(JSON.stringify(value));
}

function waitForAction(current: Run, state: ScenarioState, maxWait = lifetime) {
  current.state = state;
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      current.proceed = undefined;
      reject(new Error('Prepared scenario expired before the next action.'));
    }, Math.max(1, Math.min(maxWait, current.expiresAt - Date.now())));
    current.proceed = () => {
      clearTimeout(timer);
      current.proceed = undefined;
      resolve();
    };
  });
}

function runInDedicatedProcess(onGate: (event: ScenarioGate) => Promise<void>) {
  const child = fork(resolve('scripts/private-scenario/browser-child.ts'), [binary], {
    execArgv: ['--import', 'tsx'], windowsHide: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  return new Promise<Awaited<ReturnType<typeof runPrivateScenario>>>((accept, reject) => {
    let result: Awaited<ReturnType<typeof runPrivateScenario>> | undefined;
    child.on('message', (message: {event?: ScenarioGate; result?: typeof result}) => {
      if (message.result) result = message.result;
      if (message.event) {
        const send = (decision: string) => {
          if (child.connected) child.send(decision, () => {});
        };
        void onGate(message.event).then(() => send('continue'), () => send('stop'));
      }
    });
    child.once('error', reject);
    child.once('exit', code => {
      if (code === 0 && result) accept(result);
      else reject(new Error('The isolated scenario process did not complete.'));
    });
  });
}

function start(fiber = false) {
  const current: Run = {owner: randomBytes(32).toString('base64url'), active: true,
    expiresAt: Date.now() + lifetime, state: {phase: fiber ? 'fiber-preparing' : 'preparing'}};
  runs.set(current.owner, current);
  const execute = async () => {
    if (fiber) {
      const proof = await runFiber(ready => waitForAction(current, {phase: 'fiber-ready', fiber: ready}, 300_000));
      current.comparison = proof.comparison;
      current.state = {phase: 'fiber-complete', sha256: proof.sha256, fiber: {
        chainHash: proof.result.genesis, channelId: proof.result.channelId, fundingHash: proof.result.fundingHash,
        amountShannons: proof.result.amountShannons, paymentHash: proof.result.paymentHash,
      }};
      return;
    }
    const gate = (event: ScenarioGate) => waitForAction(current, event.phase === 'baseline-verified'
      ? {phase: event.phase, baseline: event}
      : {...current.state, phase: event.phase, environment: event});
    const result = await runInDedicatedProcess(gate);
    current.comparison = result.comparison;
    current.state = {phase: 'complete', baseline: current.state.baseline, sha256: result.sha256,
      replay: {genesis: result.replay.genesis, paymentHash: result.replay.paymentHash,
        paid: result.replay.verification.paidShannons, retained: result.replay.verification.retainedShannons ?? '',
        fee: result.replay.verification.feeShannons ?? ''}};
  };
  void execute().catch(error => {
    console.error('Scenario failed:', error instanceof Error ? error.message : error);
    current.state = {phase: 'failed', baseline: current.state.baseline};
  }).finally(() => { current.active = false; current.expiresAt = Date.now() + lifetime; });
  return current;
}

createServer((request, response) => {
  const auth = Buffer.from(request.headers.authorization ?? '');
  if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
    return send(response, 404, {error: 'Unavailable'});
  }
  for (const [key, run] of runs) {
    if (!run.active && run.expiresAt <= Date.now()) runs.delete(key);
  }
  const owner = request.headers['x-scenario-owner'];
  if (request.url?.startsWith('/workbench/')) {
    void workbench.handle(request,response,typeof owner === 'string' ? owner : '').catch(error => {
      console.error('CKB workbench request:',error.message);
      if (!response.headersSent) send(response,503,{error:'The private workbench could not finish the request.'});
      else response.end();
    });
    return;
  }
  const owned = typeof owner === 'string' ? runs.get(owner) : undefined;
  if (request.method === 'GET' && request.url === '/state') {
    return send(response, 200, {...(owned?.state ?? {phase: 'idle'}), fiberAvailable: !!fiberHostConfig()});
  }
  if (request.method === 'GET' && request.url === '/comparison' && owned?.comparison) {
    response.writeHead(200, {'content-type': 'application/json', 'cache-control': 'no-store'});
    response.end(owned.comparison);
    return;
  }
  if (request.method === 'POST' && (request.url === '/prepare' || request.url === '/prepare-fiber')) {
    if (request.url === '/prepare-fiber' && !fiberHostConfig()) return send(response, 404, {error: 'Fiber is unavailable.'});
    if (owned?.active) return send(response, 409, {error: 'Resume the active workspace.'});
    if (activeRuns()+workbench.active() >= capacity) {
      return send(response, 429, {error: 'All scenario workspaces are in use. Try again after a workspace finishes.'});
    }
    if (owned) runs.delete(owned.owner);
    const current = start(request.url === '/prepare-fiber');
    return send(response, 202, {owner: current.owner, state: current.state});
  }
  if (request.method === 'POST' && owned?.proceed) {
    const phase = owned.state.phase;
    const next = request.url === '/pay' && phase === 'baseline-ready' ? 'running-baseline' :
      request.url === '/reset' && phase === 'baseline-verified' ? 'resetting' :
      request.url === '/pay' && phase === 'replay-ready' ? 'running-replay' :
      request.url === '/pay' && phase === 'fiber-ready' ? 'fiber-paying' : null;
    if (next) {
      owned.state = {...owned.state, phase: next, environment: next === 'resetting' ? undefined : owned.state.environment};
      owned.proceed();
      return send(response, 202, owned.state);
    }
  }
  return send(response, 409, {error: 'This action is unavailable for the current workspace.'});
}).listen(config.port, '127.0.0.1', () => console.log(`Private scenario worker at ${config.origin}`));
