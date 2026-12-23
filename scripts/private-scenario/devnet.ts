import {execFile, spawn, type ChildProcess} from 'node:child_process';
import {appendFile, open, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {ClientPublicTestnet, KnownScript, Script, SignerCkbPrivateKey, Transaction, type Hex, type TransactionLike} from '@ckb-ccc/core';

const exec = promisify(execFile);
export const CKB = 100_000_000n;
export const SEED = 500n * CKB;
export const FUNDING = 123n * CKB;
export const PAYMENT = 61n * CKB;
export const FEE = 10_000n;

export type OutPoint = {tx_hash: Hex; index: Hex};
type Output = {capacity: Hex; lock: {code_hash: Hex; hash_type: 'type'; args: Hex}; type: null};
type ChainTransaction = {
  hash: Hex;
  inputs: {previous_output: OutPoint}[];
  outputs: Output[];
  outputs_data: Hex[];
};
type Block = {header: {hash: Hex; number: Hex}; transactions: ChainTransaction[]};
export type ChainRpc = ReturnType<typeof chainRpc>;

function chainRpc(port: number) {
  return async <T>(method: string, params: unknown[] = []): Promise<T> => {
    const response = await fetch(`http://127.0.0.1:${port}/`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
      redirect: 'error', signal: AbortSignal.timeout(12_000),
    }).catch(error => { throw new Error(`CKB RPC ${method}: ${error.message}`, {cause: error}); });
    if (!response.ok) throw new Error(`CKB RPC ${method}: HTTP ${response.status}`);
    const payload = await response.json();
    if (payload.error) throw new Error(JSON.stringify(payload.error));
    return payload.result as T;
  };
}

export async function waitFor<T>(description: string, check: () => Promise<T | null>, timeout = 45_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result !== null) return result;
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

async function port() {
  const socket = createServer();
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = socket.address();
    if (!address || typeof address === 'string') throw new Error('Expected a loopback TCP port.');
    return address.port;
  } finally {
    await new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  }
}

async function launch(binary: string, command: string, directory: string) {
  const log = await open(join(directory, command + '.log'), 'w', 0o600);
  try {
    const child = spawn(binary, [command], {cwd: directory, windowsHide: true, stdio: ['ignore', log.fd, log.fd]});
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    return child;
  } finally {
    await log.close();
  }
}

export async function stop(child: ChildProcess | undefined) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const ended = new Promise<void>(resolve => child.once('exit', () => resolve()));
  child.kill();
  await Promise.race([ended, delay(4_000, undefined, {ref: false})]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await ended;
  }
}

export function localClient(url: string, config?: ConstructorParameters<typeof ClientPublicTestnet>[0]) {
  return new ClientPublicTestnet({...config, url, fallbacks: []});
}

export class DevnetSigner extends SignerCkbPrivateKey {
  override async getRelatedScripts(txLike: TransactionLike) {
    const transaction = Transaction.from(txLike);
    const {script} = await this.getAddressObjSecp256k1();
    const inputs = await Promise.all(transaction.inputs.map(input => input.getCell(this.client)));
    for (const input of inputs) if (input) (input.cellOutput as {type?:Script|null}).type ??= null;
    if (!inputs.length || inputs.some(input => !input.cellOutput.lock.eq(script))) {
      throw new Error('Fixture signer only signs its own ordinary secp256k1 inputs.');
    }
    const {cellDeps} = await this.client.getKnownScript(KnownScript.Secp256k1Blake160);
    return [{script, cellDeps}];
  }
}

function matchesLock(output: Output, lock: Script) {
  return output.lock.code_hash === lock.codeHash && output.lock.hash_type === lock.hashType &&
    output.lock.args === lock.args;
}

async function initializeDevnet(binary: string, directory: string, lease: string, sponsor: Script, seedCapacity: bigint) {
  const rpcPort = await port();
  let peerPort = await port();
  while (peerPort === rpcPort) peerPort = await port();
  await exec(binary, ['init', '--chain', 'dev', '--genesis-message', lease, '--rpc-port', String(rpcPort),
    '--p2p-port', String(peerPort), '--ba-arg', sponsor.args, '--log-to', 'stdout'], {cwd: directory, windowsHide: true, timeout: 30_000});

  const config = join(directory, 'ckb.toml');
  const original = await readFile(config, 'utf8');
  await writeFile(config, original.replace('/ip4/0.0.0.0/', '/ip4/127.0.0.1/')
    .replace(/^max_outbound_peers = \d+$/m, 'max_outbound_peers = 0')
    .replace(/^discovery_local_address = true$/m, 'discovery_local_address = false'));
  await appendFile(join(directory, 'specs/dev.toml'),
    `\n[[genesis.issued_cells]]\ncapacity = ${seedCapacity}\nlock.code_hash = "${sponsor.codeHash}"\nlock.args = "${sponsor.args}"\nlock.hash_type = "${sponsor.hashType}"\n`);
  const minerConfig = join(directory, 'ckb-miner.toml');
  await writeFile(minerConfig, (await readFile(minerConfig, 'utf8'))
    .replace(/^poll_interval = 1000$/m, 'poll_interval = 200').replace(/^value = 5000$/m, 'value = 350'));

  return rpcPort;
}

export async function resumeDevnet(binary:string,directory:string,sponsor:Script,seedCapacity:bigint) {
  const config=await readFile(join(directory,'ckb.toml'),'utf8');
  const portText=config.match(/^listen_address = "127\.0\.0\.1:(\d+)"$/m)?.[1];
  const rpcPort=Number(portText);
  if (!Number.isInteger(rpcPort) || rpcPort<1024 || rpcPort>65535) throw new Error('Saved devnet RPC port is invalid.');
  return launchDevnet(binary,directory,rpcPort,sponsor,seedCapacity);
}

export async function startDevnet(binary: string, directory: string, lease: string, sponsor: Script, seedCapacity = SEED) {
  const rpcPort=await initializeDevnet(binary,directory,lease,sponsor,seedCapacity);
  return launchDevnet(binary,directory,rpcPort,sponsor,seedCapacity);
}

async function launchDevnet(binary:string,directory:string,rpcPort:number,sponsor:Script,seedCapacity:bigint) {
  let node: ChildProcess | undefined;
  let miner: ChildProcess | undefined;
  try {
    node = await launch(binary, 'run', directory);
    const rpc = chainRpc(rpcPort);
    const genesis = await waitFor('the genesis block', async () => {
      if (node?.exitCode !== null) throw new Error('CKB exited during startup. See run.log.');
      return rpc<Block | null>('get_block_by_number', ['0x0']).catch(() => null);
    });
    const chain = await rpc<{chain: string}>('get_blockchain_info');
    if (chain.chain !== 'ckb_dev' || genesis.header.number !== '0x0' ||
      (await rpc<unknown[]>('get_peers')).length) throw new Error('Expected an isolated CKB devnet.');
    const [issued, deps] = genesis.transactions;
    const seedIndex = issued.outputs.findIndex(output => BigInt(output.capacity) === seedCapacity && matchesLock(output, sponsor));
    if (seedIndex < 0 || !deps.outputs[0]) throw new Error('The genesis does not match the scenario fixture.');
    const seed: OutPoint = {tx_hash: issued.hash, index: `0x${seedIndex.toString(16)}`};
    miner = await launch(binary, 'miner', directory);
    return {
      ...connectDevnet({rpcPort,genesis:genesis.header.hash,seed,dependencyHash:deps.hash},sponsor),
      processes:[node,miner],
      close: async () => {try { await stop(miner); } finally { await stop(node); }},
    };
  } catch (error) {
    try { await stop(miner); } finally { await stop(node); }
    throw error;
  }
}

export type DevnetDescriptor = {rpcPort:number;genesis:Hex;seed:OutPoint;dependencyHash:Hex};
export function connectDevnet(descriptor:DevnetDescriptor,sponsor:Script) {
  const {rpcPort,dependencyHash}=descriptor;
  const client = localClient(`http://127.0.0.1:${rpcPort}/`, {scripts: {
      [KnownScript.Secp256k1Blake160]: {
        codeHash: sponsor.codeHash, hashType: sponsor.hashType,
        cellDeps: [{cellDep: {outPoint: {txHash: dependencyHash, index: 0}, depType: 'depGroup'}}],
      },
      // OffCKB's CCC export includes DAO metadata as well as the secp lock.
      // CCC resolves this known script while preparing ordinary transactions.
      [KnownScript.NervosDao]: {
        codeHash: '0x82d76d1b75fe2fd9a27dfbaa65a039221a380d76c926f378d3f81cf3e7e13f2e',
        hashType: 'type',
        cellDeps: [{cellDep: {outPoint: {txHash: '0x5f93600038e2b2e64bff434f0456ec3f7a48cbe59f3c413161c20a765a7cdd7a', index: 2}, depType: 'code'}}],
      },
    }});
  return {...descriptor,rpc:chainRpc(rpcPort),client};
}

type TransactionResult = {transaction: ChainTransaction | null; tx_status: {status: string; block_hash: Hex | null}};

export async function readCommit(rpc: ChainRpc, hash: Hex) {
  const result = await rpc<TransactionResult | null>('get_transaction', [hash]);
  if (result?.tx_status.status !== 'committed' || !result.tx_status.block_hash || !result.transaction) return null;
  const block = await rpc<Block>('get_block', [result.tx_status.block_hash]);
  const canonicalHash = await rpc<Hex>('get_block_hash', [block.header.number]);
  if (canonicalHash !== block.header.hash) throw new Error('The transaction block is not canonical.');
  const transaction = block.transactions.find(item => item.hash === hash);
  if (!transaction) throw new Error('The committed transaction is missing from its block.');
  return {transaction, blockHash: canonicalHash, height: block.header.number};
}

export async function verifyHandoff(input: {
  rpc: ChainRpc; genesis: Hex; seed: OutPoint; fundingHash: Hex; paymentHash: Hex; rejected: boolean;
  delegate: Script; recipient: Script;
}) {
  const {rpc, genesis, seed, fundingHash, paymentHash, rejected, delegate, recipient} = input;
  if (await rpc<Hex>('get_block_hash', ['0x0']) !== genesis) throw new Error('Wrong environment for verification.');
  const funding = await readCommit(rpc, fundingHash);
  const deposit = funding?.transaction.outputs[0];
  const sameInput = (point: OutPoint | undefined, expected: OutPoint) =>
    point?.tx_hash === expected.tx_hash && point.index === expected.index;
  if (!deposit || !sameInput(funding.transaction.inputs[0]?.previous_output, seed) ||
    deposit.type !== null || funding.transaction.outputs_data[0] !== '0x' ||
    !matchesLock(deposit, delegate) || BigInt(deposit.capacity) !== FUNDING) {
    throw new Error('The sponsor did not fund the expected delegate cell.');
  }
  const fundingPoint: OutPoint = {tx_hash: fundingHash, index: '0x0'};
  const unspent = (await rpc<{status: string}>('get_live_cell', [fundingPoint, false])).status;
  const payment = await readCommit(rpc, paymentHash);
  if (rejected) {
    const status = (await rpc<TransactionResult | null>('get_transaction', [paymentHash]))?.tx_status.status ?? 'unknown';
    if (payment || !['unknown', 'rejected'].includes(status) || unspent !== 'live') throw new Error('The rejected payment changed chain state.');
    return {fundingBlock: funding.blockHash, fundingHeight: funding.height,
      paymentStatus: status, delegateCell: unspent, paidShannons: '0'};
  }
  const [paid, retained] = payment?.transaction.outputs ?? [];
  if (!payment || !paid || !retained || payment.transaction.outputs.length !== 2 ||
    payment.transaction.inputs.length !== 1 || !sameInput(payment.transaction.inputs[0]?.previous_output, fundingPoint) ||
    unspent === 'live' || paid.type !== null || retained.type !== null ||
    payment.transaction.outputs_data.some(data => data !== '0x') ||
    !matchesLock(paid, recipient) || BigInt(paid.capacity) !== PAYMENT ||
    !matchesLock(retained, delegate) || BigInt(retained.capacity) !== FUNDING - PAYMENT - FEE) {
    throw new Error('The payment does not match the expected recipient, capacity and fee.');
  }
  const payoutCell = await rpc<{status: string}>('get_live_cell', [{tx_hash: paymentHash, index: '0x0'}, false]);
  if (payoutCell.status !== 'live') throw new Error('The recipient output is not live.');
  return {fundingBlock: funding.blockHash, fundingHeight: funding.height, paymentStatus: 'committed',
    paymentBlock: payment.blockHash, paymentHeight: payment.height, delegateCell: unspent,
    paidShannons: PAYMENT.toString(), retainedShannons: BigInt(retained.capacity).toString(), feeShannons: FEE.toString()};
}
