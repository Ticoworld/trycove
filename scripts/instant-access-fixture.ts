import assert from 'node:assert/strict';
import {randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {createServer, type IncomingMessage, type ServerResponse} from 'node:http';
import {tmpdir} from 'node:os';
import {isAbsolute, join} from 'node:path';
import {DevnetSigner, FUNDING, localClient, startDevnet} from './private-scenario/devnet';
import {db} from '../lib/db';
import {projects} from '../lib/schema';
import {saveTrialDraft, setTrialPackState} from '../lib/trials/trial-packs';

const packId = 'instant-wallet-preview';
const appId = 'instant-wallet-fixture';
const binary = process.argv[2] ?? '';
const providerUrl = new URL(process.env.TRYCOVE_INSTANT_FIXTURE_ORIGIN ?? '');
const trycoveUrl = new URL(process.env.TRYCOVE_INSTANT_FIXTURE_TRYCOVE ?? '');
const secret = process.env.TRYCOVE_INSTANT_FIXTURE_SECRET ?? '';
for (const url of [providerUrl, trycoveUrl]) {
  assert(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port && url.href === url.origin + '/');
}
assert(isAbsolute(binary) && secret.length >= 32 && process.env.TRYCOVE_PGLITE_PATH);
assert(!process.env.DATABASE_URL && !process.env.TRYCOVE_MIGRATION_DATABASE_URL && process.env.NODE_ENV !== 'production');
const expected = Buffer.from(`Bearer ${secret}`);

async function prepareIdentity() {
  const directory = await mkdtemp(join(tmpdir(), 'trycove-wallet-fixture-'));
  try {
    const signer = new DevnetSigner(localClient('http://127.0.0.1:1/'), `0x${randomBytes(32).toString('hex')}`);
    const address = await signer.getRecommendedAddressObj();
    const env = await startDevnet(binary, directory, randomUUID(), address.script, FUNDING);
    return {id: randomUUID(), address: address.toString(), env, directory};
  } catch (error) {await rm(directory, {recursive: true, force: true, maxRetries: 5}); throw error;}
}
type Identity = Awaited<ReturnType<typeof prepareIdentity>>;
type Allocation = Identity & {expiresAt: Date};
const byKey = new Map<string, Promise<Allocation>>();
const byId = new Map<string, Allocation>();
let warm: Promise<Identity>;
let closing = false;
let server: ReturnType<typeof createServer>;

function replenish() {
  warm = prepareIdentity();
  void warm.catch(error => console.error('Fixture warmup:', error.message));
}

async function dispose(identity: Identity) {
  await identity.env.close();
  await rm(identity.directory, {recursive: true, force: true, maxRetries: 5});
}

async function funded(allocation: Allocation | undefined) {
  return !!allocation && allocation.expiresAt > new Date() &&
    (await allocation.env.rpc<{status: string}>('get_live_cell', [allocation.env.seed, false])).status === 'live';
}

function json(response: ServerResponse, status: number, payload: unknown) {
  response.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store'}).end(JSON.stringify(payload));
}

function demoPage() {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Prepared wallet fixture</title><style>body{max-width:42rem;margin:2rem auto;padding:0 1rem;font:1.1rem system-ui;color:#24352e}code{overflow-wrap:anywhere}</style>
  <h1>Prepared wallet fixture</h1><p id="state" role="status">Waiting for Trycove access…</p><code id="address"></code>
  <script>
  const origin=${JSON.stringify(trycoveUrl.origin)};
  let used=false;
  window.addEventListener('message', async event=>{
    if(event.origin!==origin || event.source!==window.opener || event.data?.type!=='trycove-playground-handoff' || used)return;
    used=true; clearInterval(listener);
    const launchId=event.data.launchId;
    try {
      const response=await fetch('/activate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:event.data.token})});
      if(!response.ok)throw Error('Access could not be verified');
      const data=await response.json();
      document.getElementById('state').textContent='123 CKB available on your private devnet';
      document.getElementById('address').textContent=data.address;
      window.opener.postMessage({type:'trycove-playground-activated',launchId},origin);
    } catch {
      document.getElementById('state').textContent='Access could not be verified';
      window.opener.postMessage({type:'trycove-playground-failed',launchId},origin);
    }
  });
  const listener=setInterval(()=>window.opener?.postMessage({type:'trycove-playground-ready',version:1},origin),250);
  </script></html>`;
}

async function handle(request: IncomingMessage, response: ServerResponse) {
  if (request.method === 'GET' && new URL(request.url ?? '/', providerUrl).pathname === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}).end(demoPage());
    return;
  }
  if (closing || request.method !== 'POST') return json(response,404,{});
  const supplied = Buffer.from(request.headers.authorization ?? '');
  const isActivation = request.url === '/activate';
  if (isActivation ? request.headers.origin !== providerUrl.origin :
    supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return json(response,404,{});
  let buffer = '';
  for await (const chunk of request) {
    buffer += chunk;
    if (buffer.length > 1024) return json(response, 413, {});
  }
  const data = JSON.parse(buffer);
  if (isActivation) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(data.token ?? '')) return json(response,404,{});
    const redeem = await fetch(`${trycoveUrl.origin}/api/playground/redeem`, {
      method: 'POST', headers: {'content-type': 'application/json', authorization: `Bearer ${secret}`},
      body: JSON.stringify({applicationId: appId, token: data.token}), signal: AbortSignal.timeout(10_000), redirect: 'error',
    });
    if (!redeem.ok) return json(response,404,{});
    const ticket = await redeem.json();
    const allocation = byId.get(ticket.resourceId);
    if (!allocation || !await funded(allocation)) return json(response,404,{});
    return json(response,200,{address: allocation.address, genesis: allocation.env.genesis});
  }
  if (data.applicationId !== appId) return json(response,404,{});
  if (request.url === '/__playground/readiness') {
    return await funded(byId.get(data.resourceId)) ?
      json(response,200,{ready:true, applicationId:appId, resourceId:data.resourceId}) : json(response,404,{});
  }
  if (request.url !== '/__playground/provision' || data.packId !== packId || data.packVersion !== 1 ||
    data.minutes !== 5 || !/^[A-Za-z0-9_-]{43}$/.test(data.idempotencyKey ?? '')) return json(response,404,{});
  let allocated = byKey.get(data.idempotencyKey);
  if (!allocated) {
    if (byId.size >= 3 || byKey.size >= 16) return json(response,429,{});
    const reserved = warm;
    replenish();
    allocated = reserved.then(identity => {
      const grant = {...identity, expiresAt: new Date(Date.now() + 300_000)};
      byId.set(identity.id, grant);
      return grant;
    });
    byKey.set(data.idempotencyKey, allocated);
  }
  const allocation = await allocated;
  if (!await funded(allocation)) return json(response,404,{});
  return json(response,200,{resourceId: allocation.id, launchUrl: providerUrl.href, expiresAt: allocation.expiresAt.toISOString()});
}

async function main() {
  if (process.argv[3] === '--seed') {
    await db.insert(projects).values({id:packId,name:'Prepared wallet fixture',description:'Explore prefunded private CKB state.',
      sourceUrl:'https://github.com/nervosnetwork/ckb',revision:'preview-fixture',observedAt:new Date(),registryState:'published'}).onConflictDoNothing();
    await saveTrialDraft({id:packId,productId:packId,description:'Open a disposable funded wallet without connecting a wallet.',
      safety:['Private CKB devnet'],prerequisites:[],request:{kind:'builder-declared',text:'Can a guest open funded test state?'},
      application:{name:'Prepared wallet fixture',url:providerUrl.href,version:'1',network:'Private CKB devnet'},
      preparedResource:{applicationId:appId,allocationMinutes:5,description:'Trycove prepares the identity and opens the wallet.'},
      tasks:[{id:'balance',title:'Inspect the prepared balance',instructions:'Open the wallet and check its balance.',
        expected:'123 CKB on the private devnet.',observe:['Read the funded balance']}]});
    await setTrialPackState(packId,1,'published');
    return;
  }
  replenish();
  await warm;
  server = createServer((request,response) => {
    void handle(request,response).catch(error => {
      console.error('Prepared fixture:',error.message);
      if (!response.headersSent) json(response,503,{});
    });
  });
  server.listen(Number(providerUrl.port),'127.0.0.1',()=>console.log(`Prepared app ready at ${providerUrl.origin}`));
  const expiry = setInterval(() => {
    for (const grant of byId.values()) {
      if (grant.expiresAt <= new Date()) {
        byId.delete(grant.id);
        void dispose(grant).catch(error => console.error(error.message));
      }
    }
  },1000);
  async function close() {
    if(closing)return;
    closing=true;
    clearInterval(expiry);
    server.close();
    const unused=await warm.catch(()=>undefined);
    await Promise.allSettled([...byId.values(),...(unused?[unused]:[])].map(dispose));
  }
  process.once('SIGINT',()=>void close());
  process.once('SIGTERM',()=>void close());
}

main().then(()=>{if(process.argv[3]==='--seed')process.exit(0);})
  .catch(error=>{console.error(error instanceof Error?error.message:error);process.exit(1);});
