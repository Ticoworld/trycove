export const scenarioStages = [
  'idle', 'preparing', 'baseline-ready', 'running-baseline', 'baseline-verified',
  'resetting', 'replay-ready', 'running-replay', 'complete', 'failed',
  'fiber-preparing', 'fiber-ready', 'fiber-paying', 'fiber-complete',
] as const;

export type ScenarioState = {
  phase: typeof scenarioStages[number];
  environment?: {genesis: string; fundingHash: string; delegateLock: string; availableShannons: string};
  baseline?: {genesis: string; fundingHash: string; paymentHash: string; reason: string};
  replay?: {genesis: string; paymentHash: string; paid: string; retained: string; fee: string};
  sha256?: string;
  fiberAvailable?: boolean;
  fiber?: {chainHash: string; channelId: string; fundingHash: string; amountShannons: string;
    outboundShannons?: string; paymentHash?: string};
};

export function scenarioWorkerConfig() {
  try {
    const endpoint = new URL(process.env.TRYCOVE_SCENARIO_WORKER_URL ?? '');
    const secret = process.env.TRYCOVE_SCENARIO_WORKER_SECRET;
    if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1' || !endpoint.port ||
      endpoint.pathname !== '/' || endpoint.search || endpoint.hash || endpoint.username || endpoint.password ||
      !secret || !/^[A-Za-z0-9_-]{32,120}$/.test(secret)) return null;
    return {origin: endpoint.origin, port: Number(endpoint.port), secret};
  } catch { return null; }
}

export function scenarioPreviewConfig() {
  if (process.env.TRYCOVE_NATIVE_WORKER_DISABLED === '1') return null;
  if (process.env.NODE_ENV !== 'production' && !process.env.NETLIFY && !process.env.VERCEL &&
    !process.env.TRYCOVE_SCENARIO_PREVIEW_ORIGIN) {
    const worker = scenarioWorkerConfig();
    return worker ? {workerOrigin: worker.origin, secret: worker.secret, previewOrigin: null, eligibleUsers: [] as string[]} : null;
  }
  try {
    const preview = new URL(process.env.TRYCOVE_SCENARIO_PREVIEW_ORIGIN ?? '');
    const worker = new URL(process.env.TRYCOVE_SCENARIO_WORKER_URL ?? '');
    const secret = process.env.TRYCOVE_SCENARIO_WORKER_SECRET ?? '';
    const eligibleUsers = (process.env.TRYCOVE_SCENARIO_PREVIEW_USERS ?? '').split(',').map(id => id.trim()).filter(Boolean);
    if (preview.protocol !== 'https:' || preview.origin + '/' !== preview.href ||
      (worker.protocol !== 'https:' && !scenarioWorkerConfig()) || worker.origin + '/' !== worker.href ||
      !/^[A-Za-z0-9_-]{32,120}$/.test(secret) || !eligibleUsers.length ||
      eligibleUsers.some(id => !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))) return null;
    return {workerOrigin: worker.origin, secret, previewOrigin: preview.origin, eligibleUsers};
  } catch { return null; }
}
