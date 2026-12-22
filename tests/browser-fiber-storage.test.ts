import {afterEach, expect, test, vi} from 'vitest';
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
