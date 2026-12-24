import {Address, ClientPublicTestnet, SignerCkbPrivateKey, hexFrom} from '@ckb-ccc/core';
import type {Fiber, HexString, NodeInfoResult} from '@nervosnetwork/fiber-js';
import {parseDocument} from 'yaml';

const rpc = 'https://testnet.ckbapp.dev/';
const database = 'trycove:testnet:fiber';
const keys = ['trycove:fiber:testnet-key:v1', 'trycove:fiber:testnet-ckb-key:v1'] as const;
export const fiberStorageKey = (key: string, sessionId?: string) => sessionId ? `${key}:room:${sessionId}` : key;
export const router = {
  pubkey: '02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71',
  address: '/dns4/bottle.fiber.channel/tcp/443/wss/p2p/QmXen3eUHhywmutEzydCsW4hXBoeVmdET2FJvMX69XJ1Eo',
};
export const oneCkb = 100_000_000n;
export const channelCapacity = 500n * oneCkb;
export const rpcNumber = (value: bigint): HexString => `0x${value.toString(16)}`;
export const ckbClient = () => new ClientPublicTestnet({url: rpc, fallbacks: []});

export function fundingAddress(info: NodeInfoResult, client: ClientPublicTestnet) {
  const script = info.default_funding_lock_script;
  return Address.fromScript({codeHash: script.code_hash, hashType: script.hash_type, args: script.args}, client);
}

function credential(storageKey: string, generate: () => Uint8Array) {
  const stored = localStorage.getItem(storageKey);
  if (stored !== null) {
    const bytes = Uint8Array.from(atob(stored), char => char.charCodeAt(0));
    if (bytes.length !== 32) throw new Error('The saved Fiber identity could not be read. Its data was kept for recovery.');
    return bytes;
  }
  const bytes = generate();
  localStorage.setItem(storageKey, btoa(String.fromCharCode(...bytes)));
  return bytes;
}

export function fiberBrowserSigner(sessionId:string) {
  return new SignerCkbPrivateKey(ckbClient(),hexFrom(credential(fiberStorageKey(keys[1],sessionId),() => {
    throw new Error('Start the assigned browser wallet first.');
  })));
}

export async function createBrowserFiber(onCreate: (fiber: Fiber) => void, sessionId?: string,
  initializing?: () => void) {
  const {Fiber, randomSecretKey} = await import('@nervosnetwork/fiber-js');
  initializing?.();
  const [nodeKey, ckbKey] = keys.map(key => credential(fiberStorageKey(key, sessionId), randomSecretKey));
  const node = new Fiber();
  onCreate(node);
  const config = parseDocument(node.getDefaultConfig('testnet', rpc), {schema: 'failsafe'});
  config.setIn(['fiber', 'bootnode_addrs'], []);
  config.setIn(['fiber', 'announce_listening_addr'], 'false');
  await node.start(config.toString(), nodeKey, ckbKey, undefined, 'error', fiberStorageKey(database, sessionId));
  return node;
}

export async function connectRouter(node: Fiber) {
  if (!(await node.listPeers()).peers.some(peer => peer.pubkey === router.pubkey)) {
    await node.connectPeer({address: router.address, save: true});
  }
}

const paymentHistory = 'trycove:fiber:testnet:payments:v1';
export type PaymentRecord = {hash: HexString; direction: 'sent' | 'received'};

export function readPayments(sessionId?: string): PaymentRecord[] {
  const value: unknown = JSON.parse(localStorage.getItem(fiberStorageKey(paymentHistory, sessionId)) ?? '[]');
  if (!Array.isArray(value) || value.some(entry => !entry || !/^0x[0-9a-f]{64}$/i.test(entry.hash) ||
    (entry.direction !== 'sent' && entry.direction !== 'received'))) throw new Error('The saved payment journal could not be read.');
  return value;
}

export function recordPayment(hash: HexString, direction: PaymentRecord['direction'], sessionId?: string) {
  const records = readPayments(sessionId);
  if (records.some(entry => entry.hash === hash && entry.direction === direction)) return;
  localStorage.setItem(fiberStorageKey(paymentHistory, sessionId), JSON.stringify([{hash, direction}, ...records]));
}

export function newPreimage(): HexString {
  return `0x${Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}
