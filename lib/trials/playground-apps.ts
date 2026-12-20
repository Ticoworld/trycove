import {createHmac} from 'node:crypto';
import {z} from 'zod';

// Credentials are configured only in the server environment. Room snapshots
// contain the public identifier, never the credential.
export function playgroundApplication(id: string) {
  try {
    const entries: unknown = JSON.parse(process.env.TRYCOVE_PLAYGROUND_APPLICATIONS ?? '{}');
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return null;
    const entry = (entries as Record<string, unknown>)[id];
    if (entry && typeof entry === 'object') {
      const {origin, secret, provisionPacks, provisionClaimLimit} = entry as Record<string, unknown>;
      if (typeof origin !== 'string' || typeof secret !== 'string' || secret.length < 32) return null;
      const url = new URL(origin);
      if (url.origin !== origin || url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))) return null;
      const packs = z.array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80)).max(100).safeParse(provisionPacks);
      const limit = z.number().int().min(1).max(100).safeParse(provisionClaimLimit);
      return {origin, secret, provisionPacks: packs.success ? packs.data : [],
        provisionClaimLimit: limit.success ? limit.data : 6};
    }
    if (id === 'legacy' && process.env.TRYCOVE_PLAYGROUND_APP_ORIGIN && (process.env.TRYCOVE_PLAYGROUND_APP_SECRET?.length ?? 0) >= 32)
      return {origin: process.env.TRYCOVE_PLAYGROUND_APP_ORIGIN, secret: process.env.TRYCOVE_PLAYGROUND_APP_SECRET!,
        provisionPacks: [], provisionClaimLimit: 1};
  } catch { /* Invalid configuration is unavailable. */ }
  return null;
}

const provisionedIdentity = z.object({
  resourceId: z.uuid(), launchUrl: z.string().url().max(2048), expiresAt: z.iso.datetime(),
}).strict();

export async function provisionPlaygroundIdentity(input: {
  applicationId: string; packId: string; packVersion: number; sessionId: string; minutes: number;
}) {
  const app = playgroundApplication(input.applicationId);
  if (!app?.provisionPacks.includes(input.packId)) return null;
  const idempotencyKey = createHmac('sha256', app.secret)
    .update(JSON.stringify([input.applicationId, input.packId, input.packVersion, input.sessionId])).digest('base64url');
  try {
    const response = await fetch(`${app.origin}/__playground/provision`, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8_000),
      headers: {'content-type': 'application/json', authorization: `Bearer ${app.secret}`},
      body: JSON.stringify({applicationId: input.applicationId, packId: input.packId,
        packVersion: input.packVersion, idempotencyKey, minutes: input.minutes}),
    });
    if (!response.ok) return null;
    const result = provisionedIdentity.parse(await response.json());
    const url = new URL(result.launchUrl);
    if (url.origin !== app.origin || url.username || url.password || url.search || url.hash ||
      /[0-9a-f]{64}/i.test(decodeURIComponent(url.pathname))) return null;
    const now = Date.now();
    const expiresAt = new Date(Math.min(Date.parse(result.expiresAt), now + input.minutes * 60_000));
    if (expiresAt.getTime() <= now) return null;
    return {id: result.resourceId, launchUrl: url.href, expiresAt};
  } catch { return null; }
}

export async function confirmPlaygroundResource(id:string, resourceId:string) {
  const app=playgroundApplication(id);
  if(!app)return false;
  try {
    const response=await fetch(`${app.origin}/__playground/readiness`,{method:'POST',redirect:'error',headers:{'content-type':'application/json',authorization:`Bearer ${app.secret}`},body:JSON.stringify({applicationId:id,resourceId}),signal:AbortSignal.timeout(10000),cache:'no-store'});
    if(!response.ok)return false;
    const result=await response.json();
    return result?.ready===true && result.applicationId===id && result.resourceId===resourceId;
  } catch {return false;}
}
