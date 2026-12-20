import {afterEach, expect, it, vi} from 'vitest';
import {DraftSchema} from '../lib/trials/room-definitions';

const definition = {
  id: 'capacity-handoff', productId: 'fixture', description: 'Private fixture',
  request: {kind: 'builder-declared', text: 'Verify the result'},
  tasks: [{id: 'pay', title: 'Pay', instructions: 'Forward the payment', observe: ['Read the output']}],
  safety: ['Use the private devnet'], prerequisites: [],
};

function accepts(url: string) {
  return DraftSchema.safeParse({...definition, application: {
    name: 'Fixture', url, network: 'Private devnet', version: 'fixture',
  }}).success;
}

afterEach(() => vi.unstubAllEnvs());

it('accepts a loopback application URL only with the explicit local Playground setting', () => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('VERCEL', undefined);
  vi.stubEnv('NETLIFY', undefined);
  vi.stubEnv('TRYCOVE_PLAYGROUND_LOCAL', '0');
  expect(accepts('http://127.0.0.1:4567/')).toBe(false);
  vi.stubEnv('TRYCOVE_PLAYGROUND_LOCAL', '1');
  expect(accepts('http://127.0.0.1:4567/')).toBe(true);
  expect(accepts('http://localhost:4567/')).toBe(false);
  expect(accepts('http://127.0.0.1:4567/?token=x')).toBe(false);
  expect(accepts('http://user:password@127.0.0.1:4567/')).toBe(false);
});

it('keeps hosted Trial Packs HTTPS-only even if the local setting is enabled', () => {
  vi.stubEnv('TRYCOVE_PLAYGROUND_LOCAL', '1');
  vi.stubEnv('NODE_ENV', 'production');
  expect(accepts('https://example.org/app')).toBe(true);
  expect(accepts('http://127.0.0.1:4567/')).toBe(false);
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('NETLIFY', 'true');
  expect(accepts('http://127.0.0.1:4567/')).toBe(false);
});
