import {cookies} from 'next/headers';
import {scenarioPreviewAccess} from '../../../lib/trials/scenario-preview-access';

const actions = new Set(['prepare', 'prepare-fiber', 'pay', 'reset']);
const fail = (status: number, error: string) =>
  Response.json({error}, {status, headers: {'Cache-Control': 'no-store'}});

async function forward(request: Request, action: string, method: 'POST' | 'GET') {
  const access = await scenarioPreviewAccess();
  const host = request.headers.get('host') ?? '';
  if (!access || (access.config.previewOrigin ? new URL(access.config.previewOrigin).host !== host :
    !/^127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(host))) {
    return fail(404, 'The private scenario preview is unavailable.');
  }
  const {config, cookie} = access;
  if (method === 'POST' && request.headers.get('origin') !== (config.previewOrigin ?? `http://${host}`)) {
    return fail(403, 'Open the scenario from this Trycove origin.');
  }
  const jar = await cookies();
  const owner = jar.get(cookie)?.value;
  const headers: Record<string, string> = {authorization: `Bearer ${config.secret}`};
  if (owner && /^[A-Za-z0-9_-]{43}$/.test(owner)) headers['x-scenario-owner'] = owner;
  try {
    const upstream = await fetch(`${config.workerOrigin}/${action}`, {
      method, headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5_000),
    });
    if ((action === 'prepare' || action === 'prepare-fiber') && upstream.ok) {
      const result = await upstream.json();
      if (!/^[A-Za-z0-9_-]{43}$/.test(result.owner)) return fail(502, 'The worker did not reserve a workspace.');
      jar.set(cookie, result.owner, {httpOnly: true, secure: !!config.previewOrigin, sameSite: 'strict',
        path: '/api/scenario-preview', maxAge: 2400});
      return Response.json(result.state, {status: 202, headers: {'Cache-Control': 'no-store'}});
    }
    return new Response(upstream.body, {status: upstream.status, headers: {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      ...(action === 'comparison' && upstream.ok ? {'Content-Disposition': 'attachment; filename="trycove-comparison.json"'} : {}),
    }});
  } catch { return fail(503, 'The private scenario worker could not be reached.'); }
}

export function GET(request: Request) {
  return forward(request, new URL(request.url).searchParams.has('download') ? 'comparison' : 'state', 'GET');
}

export function POST(request: Request) {
  const action = new URL(request.url).searchParams.get('action') ?? '';
  if (!actions.has(action)) return fail(400, 'Unknown scenario action.');
  return forward(request, action, 'POST');
}
