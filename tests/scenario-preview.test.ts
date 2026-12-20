import {afterEach, expect, it, vi} from 'vitest';
import {scenarioPreviewConfig, scenarioWorkerConfig} from '../lib/trials/scenario-preview';

afterEach(() => vi.unstubAllEnvs());

it('requires a local worker and stays disabled on a normal production install', () => {
  vi.stubEnv('TRYCOVE_SCENARIO_WORKER_URL', 'http://127.0.0.1:31891');
  vi.stubEnv('TRYCOVE_SCENARIO_WORKER_SECRET', 'x'.repeat(32));
  vi.stubEnv('TRYCOVE_SCENARIO_PREVIEW_ORIGIN', '');
  vi.stubEnv('VERCEL', undefined);
  vi.stubEnv('NETLIFY', undefined);
  vi.stubEnv('NODE_ENV', 'test');
  expect(scenarioPreviewConfig()?.previewOrigin).toBeNull();
  vi.stubEnv('NODE_ENV', 'production');
  expect(scenarioPreviewConfig()).toBeNull();
});

it('requires an exact staging HTTPS origin and an explicit hosted allowlist', () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('TRYCOVE_SCENARIO_WORKER_URL', 'https://worker.example.org');
  vi.stubEnv('TRYCOVE_SCENARIO_WORKER_SECRET', 'x'.repeat(32));
  vi.stubEnv('TRYCOVE_SCENARIO_PREVIEW_ORIGIN', 'https://staging.example.org');
  vi.stubEnv('TRYCOVE_SCENARIO_PREVIEW_USERS', '');
  expect(scenarioPreviewConfig()).toBeNull();
  vi.stubEnv('TRYCOVE_SCENARIO_PREVIEW_USERS', '00000000-0000-4000-8000-000000000001');
  expect(scenarioPreviewConfig()?.previewOrigin).toBe('https://staging.example.org');
  expect(scenarioWorkerConfig()).toBeNull();
  vi.stubEnv('TRYCOVE_SCENARIO_PREVIEW_ORIGIN', 'https://staging.example.org/app');
  expect(scenarioPreviewConfig()).toBeNull();
});
