import {and,eq} from 'drizzle-orm';
import {AsyncLocalStorage} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';
import {readdir,readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {drizzle as pgDrizzle} from 'drizzle-orm/node-postgres';
import {Pool} from 'pg';
import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import * as schema from '../lib/schema';
import type {db} from '../lib/db';
import {crowdCellCampaignDraft} from '../lib/trials/crowdcell-campaign-room';
import {TRIAL_RESOURCE_CLAIM_WINDOW_MS,TRIAL_START_ATTEMPT_LIMIT,TRIAL_START_ATTEMPT_WINDOW_MS,trialStartAttemptAllowed} from '../lib/trials/resource-claim-throttle';
import {saveTrialDraft,setTrialPackState} from '../lib/trials/trial-packs';
import {endWalletSession} from '../lib/trials/end-wallet-session';
import {recoverablePoolExposure} from '../lib/trials/pudge-accounting';
import {advancePayout,type PayoutChain} from '../lib/trials/payout-journal';
import {POST} from '../app/trials/rooms/[packId]/sessions/[sessionId]/wallet/requests/route';
import {startGuidedTrial} from '../app/trials/rooms/[packId]/actions';

const fixture=vi.hoisted(()=>({database:null as unknown,balance:vi.fn(),visitor:null as AsyncLocalStorage<string>|null,cookies:new Map<string,string>()}));
// Some modules keep the database they were loaded with, so hand them one that always asks the fixture.
vi.mock('../lib/db',()=>({db:new Proxy({},{get:(_,key)=>{
  const value=Reflect.get(fixture.database as object,key);
  return typeof value==='function'?value.bind(fixture.database):value;
}})}));
vi.mock('../lib/authorization',()=>({authenticatedUser:async()=>null}));
vi.mock('../lib/trials/pudge-chain',async original=>({...await original<object>(),pudgeAddress:async(value:string)=>value,pudgeBalance:fixture.balance}));
vi.mock('next/headers',()=>({cookies:async()=>({set:(_:string,token:string,options:{path:string})=>{fixture.cookies.set(options.path.split('/').at(-1)!,token);},
  get:()=>({value:fixture.cookies.get(fixture.visitor!.getStore()!)})}),
  headers:async()=>({get:(name:string)=>name==='x-nf-client-connection-ip'?fixture.visitor!.getStore():null})}));

const draft=crowdCellCampaignDraft('available'),poolId=randomUUID(),secret='s'.repeat(40);
// Real simultaneous connections need PostgreSQL; only ever a throwaway database on this machine.
const url=process.env.TRYCOVE_START_TEST_DATABASE_URL;
if(url&&(!['127.0.0.1','localhost'].includes(new URL(url).hostname)||new URL(url).pathname!=='/trycove_start_test'))
  throw new Error('Start tests only run against the local trycove_start_test database.');
let close:()=>Promise<void>,database:typeof db;

const visitor=fixture.visitor=new AsyncLocalStorage<string>();
const start=(ip:string)=>visitor.run(ip,()=>startGuidedTrial(draft.id,true));
const health=(checkedAt:Date)=>database.update(schema.trialWalletRecoveryHealth).set({checkedAt});
const count=async()=>({sessions:(await database.select().from(schema.guidedTrialSessions)).length,
  allocations:(await database.select().from(schema.pudgeAllocations)).length});
const age=async(ms:number)=>{for(const row of await database.select().from(schema.trialResourceClaimLimits))
  await database.update(schema.trialResourceClaimLimits).set({windowStartedAt:new Date(row.windowStartedAt.getTime()-ms)})
    .where(eq(schema.trialResourceClaimLimits.bucketKey,row.bucketKey));};

beforeAll(async()=>{
  const files=(await readdir('migrations')).filter(name=>name.endsWith('.sql')).sort();
  const migrations=await Promise.all(files.map(name=>readFile('migrations/'+name,'utf8')));
  if(url){
    const pool=new Pool({connectionString:url,max:10,connectionTimeoutMillis:10_000});
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    for(const sql of migrations)await pool.query(sql);
    database=pgDrizzle(pool,{schema}) as unknown as typeof db;close=()=>pool.end();
  }else{
    const local=new PGlite();
    for(const sql of migrations)await local.exec(sql);
    database=drizzle(local,{schema}) as unknown as typeof db;close=()=>local.close();
  }
  fixture.database=database;
  vi.stubEnv('VERCEL','');
  vi.stubEnv('TRYCOVE_TRIAL_ADMISSIONS_PAUSED','');
  vi.stubEnv('TRYCOVE_CONTROLLED_FUNDING','1');
  vi.stubEnv('TRYCOVE_MANAGED_WALLET_KEY','f'.repeat(64));
  vi.stubEnv('TRYCOVE_MANAGED_PREVIEW_THROTTLE_SECRET',secret);
  vi.stubEnv('TRYCOVE_FUNDED_KHIE_PACKS',`${draft.id}|${poolId}|https://crowdcell.vercel.app|session|crowdcell-create|3`);
  await database.insert(schema.projects).values({id:draft.productId,name:'CrowdCell',description:'Fixture',sourceUrl:'',revision:'fixture',
    observedAt:new Date(),registryState:'published'});
  await saveTrialDraft(draft,database,undefined,{requestContext:'organizer'});
  await setTrialPackState(draft.id,1,'published',database);
  await database.insert(schema.pudgePools).values({id:poolId,packId:draft.id,packVersion:1,address:'pool',recoveryAddress:'owner',
    budgetCkb:12350,allocationCkb:494,hostedExpiresAt:new Date(Date.now()+3_600_000)});
  await database.insert(schema.trialWalletRecoveryHealth).values({poolId,checkedAt:new Date()});
},120_000);
afterAll(async()=>{vi.unstubAllEnvs();await close();});
beforeEach(async()=>{
  fixture.balance.mockReset().mockResolvedValue(20_000n*100_000_000n);
  await database.delete(schema.trialResourceClaimLimits);
  await database.update(schema.preparedResources).set({expiresAt:new Date(0)});
  await health(new Date());
});

it('gives an admitted connection one start every 10 minutes',async()=>{
  expect(await start('203.0.113.1')).toMatchObject({sessionId:expect.any(String)});
  const before=await count();
  expect(await start('203.0.113.1')).toBeNull();
  await age(TRIAL_RESOURCE_CLAIM_WINDOW_MS-30_000);
  expect(await start('203.0.113.1')).toBeNull();
  expect(await count()).toEqual(before);
  expect(await start('203.0.113.2')).not.toBeNull();
  await age(30_000);
  expect(await start('203.0.113.1')).not.toBeNull();
});

it('lets a visitor straight in after a refusal, whatever refused them',async()=>{
  const before=await count(),ip='203.0.113.3';
  await health(new Date(0));
  expect(await start(ip)).toBeNull();
  await health(new Date());
  fixture.balance.mockResolvedValue(0n);
  expect(await start(ip)).toBeNull();
  fixture.balance.mockRejectedValue(new Error('Pudge did not answer'));
  await expect(start(ip)).rejects.toThrow('Pudge did not answer');
  expect(await count()).toEqual(before);
  fixture.balance.mockResolvedValue(20_000n*100_000_000n);
  expect(await start(ip)).not.toBeNull();
  expect(await start(ip)).toBeNull();
  expect(await count()).toEqual({sessions:before.sessions+1,allocations:before.allocations+1});
});

it('admits a refused visitor when a place frees up',async()=>{
  for(const ip of ['203.0.113.11','203.0.113.12','203.0.113.13'])expect(await start(ip)).not.toBeNull();
  expect(await start('203.0.113.14')).toBeNull();
  await database.update(schema.preparedResources).set({expiresAt:new Date(0)});
  expect(await start('203.0.113.14')).not.toBeNull();
});

it('admits one of many simultaneous starts from one connection',async()=>{
  const before=await count();
  const results=await Promise.all(Array.from({length:15},()=>start('203.0.113.20')));
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await count()).toEqual({sessions:before.sessions+1,allocations:before.allocations+1});
},30_000);

it('fills the room exactly under simultaneous starts, and only those admitted use their turn',async()=>{
  const ips=Array.from({length:8},(_,index)=>`203.0.113.${30+index}`);
  const results=await Promise.all(ips.map(start));
  expect(results.filter(Boolean)).toHaveLength(3);
  await database.update(schema.preparedResources).set({expiresAt:new Date(0)});
  expect(await start(ips[results.findIndex(result=>!result)])).not.toBeNull();
  expect(await start(ips[results.findIndex(Boolean)])).toBeNull();
},30_000);

it('stops a connection hammering refused starts, for a minute only',async()=>{
  await health(new Date(0));
  for(let i=0;i<TRIAL_START_ATTEMPT_LIMIT;i++)expect(await start('203.0.113.40')).toBeNull();
  await health(new Date());
  expect(await start('203.0.113.40')).toBeNull();
  expect(await start('203.0.113.41')).not.toBeNull();
  await age(TRIAL_START_ATTEMPT_WINDOW_MS);
  expect(await start('203.0.113.40')).not.toBeNull();
  const now=new Date();
  for(let i=0;i<TRIAL_START_ATTEMPT_LIMIT;i++)expect(await trialStartAttemptAllowed('203.0.113.42',draft.id,secret,database,now)).toBe(true);
  expect(await trialStartAttemptAllowed('203.0.113.42',draft.id,secret,database,now)).toBe(false);
});

const sessionOf=async(ip:string)=>(await start(ip))!.sessionId;
/** The browser that owns a session, talking to the real wallet route. */
const ask=(sessionId:string,body:object,as=sessionId)=>visitor.run(as,()=>POST(new Request('https://trycove.example/',{method:'POST',
  headers:{'content-type':'application/json','sec-fetch-site':'same-origin'},body:JSON.stringify(body)}),
  {params:Promise.resolve({packId:draft.id,sessionId})}));
const payment={hash:'0x'+'ab'.repeat(32)};
const requested=async(ip:string)=>{
  const sessionId=await sessionOf(ip);
  await database.update(schema.pudgeAllocations).set({state:'paid',payoutTx:'0x'+randomUUID().replaceAll('-','').repeat(2),outputIndex:0})
    .where(eq(schema.pudgeAllocations.sessionId,sessionId));
  await database.insert(schema.quotaCellApprovals).values({sessionId,kind:'payment',...payment,unsignedTransaction:'0x00'});
  return sessionId;
};
const state=async(sessionId:string)=>{
  const [[resource],[approval]]=await Promise.all([
    database.select().from(schema.preparedResources).where(eq(schema.preparedResources.assignedSessionId,sessionId)),
    database.select().from(schema.quotaCellApprovals).where(and(eq(schema.quotaCellApprovals.sessionId,sessionId),eq(schema.quotaCellApprovals.kind,'payment')))]);
  return {open:resource.expiresAt!>new Date(),approval:approval?.state};
};

it('frees a full pool as soon as its tester ends a trial, and only for its owner',async()=>{
  const sessions=[await sessionOf('198.51.100.1'),await sessionOf('198.51.100.2'),await sessionOf('198.51.100.3')];
  expect(await start('198.51.100.4')).toBeNull();
  expect((await ask(sessions[0],{action:'end'},sessions[1])).status).toBe(403);
  expect(await start('198.51.100.4')).toBeNull();
  expect((await ask(sessions[0],{action:'end'})).status).toBe(200);
  expect((await ask(sessions[0],{action:'end'})).status).toBe(200);
  expect(await start('198.51.100.1')).toBeNull();
  expect(await start('198.51.100.4')).not.toBeNull();
  expect(await endWalletSession('missing-session-000')).toBe('missing');
});

it('cancels a payout nobody signed, so an unfunded trial costs the day nothing',async()=>{
  const sessionId=await sessionOf('198.51.100.11');
  await endWalletSession(sessionId);
  const chain=new Proxy({address:'pool'},{get:(target,key)=>key==='address'?target.address:()=>{throw new Error('The chain must not be used.');}}) as unknown as PayoutChain;
  await advancePayout({poolId,expiresAt:new Date(Date.now()+60_000),sessionId},chain,database);
  const [allocation]=await database.select().from(schema.pudgeAllocations).where(eq(schema.pudgeAllocations.sessionId,sessionId));
  expect(allocation.state).toBe('cancelled');
  expect(recoverablePoolExposure([allocation])).toEqual({dailyCkb:0,outstandingCkb:0});
});

it('never ends a trial under an approved payment, even when both arrive together',async()=>{
  const waiting=await requested('198.51.100.21');
  expect((await ask(waiting,{action:'end'})).status).toBe(200);
  expect((await ask(waiting,{action:'decide',kind:'payment',...payment,approve:true})).status).toBe(403);
  expect(await state(waiting)).toEqual({open:false,approval:'pending'});

  const approved=await requested('198.51.100.22');
  expect((await ask(approved,{action:'decide',kind:'payment',...payment,approve:true})).status).toBe(200);
  expect((await ask(approved,{action:'end'})).status).toBe(409);
  expect(await state(approved)).toEqual({open:true,approval:'approved'});

  for(let turn=0;turn<6;turn++){
    await database.update(schema.preparedResources).set({expiresAt:new Date(0)});
    const both=await requested(`198.51.100.${30+turn}`);
    const calls=[()=>ask(both,{action:'end'}),()=>ask(both,{action:'decide',kind:'payment',...payment,approve:true})];
    await Promise.all((turn%2?calls.reverse():calls).map(call=>call()));
    expect([{open:false,approval:'pending'},{open:true,approval:'approved'}]).toContainEqual(await state(both));
  }
});
