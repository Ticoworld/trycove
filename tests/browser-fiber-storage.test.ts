import {afterEach, expect, test, vi} from 'vitest';
import {ClientPublicTestnet,SignerCkbPrivateKey,verifyMessageCkbSecp256k1} from '@ckb-ccc/core';
import {randomBytes} from 'node:crypto';
import {fiberStorageKey, readPayments, recordPayment} from '../app/fiber/browser-fiber';

const hash = `0x${'12'.repeat(32)}` as const;

function installStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
}

afterEach(() => vi.unstubAllGlobals());

test('the CKB wallet proof verifies only for its original funding challenge', async () => {
  const wallet = new SignerCkbPrivateKey(new ClientPublicTestnet(),`0x${randomBytes(32).toString('hex')}`);
  const challenge = 'Trycove Fiber Pudge allocation for room session one';
  const key = await wallet.getIdentity();
  const signature = await wallet.signMessageRaw(challenge);
  expect(verifyMessageCkbSecp256k1(challenge,signature,key)).toBe(true);
  expect(verifyMessageCkbSecp256k1(challenge+'other',signature,key)).toBe(false);
});

test('Fiber rooms keep separate payment journals and preserve the standalone namespace', () => {
  installStorage();
  recordPayment(hash, 'sent', 'sender-room');
  recordPayment(hash, 'sent', 'sender-room');
  recordPayment(hash, 'received', 'receiver-room');
  expect(readPayments('sender-room')).toEqual([{hash, direction: 'sent'}]);
  expect(readPayments('receiver-room')).toEqual([{hash, direction: 'received'}]);
  expect(readPayments()).toEqual([]);
  expect(fiberStorageKey('trycove:testnet:fiber')).toBe('trycove:testnet:fiber');
  expect(fiberStorageKey('trycove:testnet:fiber', 'sender-room')).not.toBe(fiberStorageKey('trycove:testnet:fiber', 'receiver-room'));
});

test('a damaged Fiber payment journal cannot silently lose a saved request', () => {
  installStorage();
  const key = fiberStorageKey('trycove:fiber:testnet:payments:v1', 'sender-room');
  localStorage.setItem(key, '[{"hash":"unknown","direction":"sent"}]');
  expect(() => recordPayment(hash, 'sent', 'sender-room')).toThrow('The saved payment journal could not be read.');
  expect(localStorage.getItem(key)).toContain('unknown');
});
