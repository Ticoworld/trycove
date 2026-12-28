import {eq} from 'drizzle-orm';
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
import {startGuidedTrial} from '../app/trials/rooms/[packId]/actions';

const fixture=vi.hoisted(()=>({database:null as unknown,balance:vi.fn(),visitor:null as AsyncLocalStorage<string>|null}));
vi.mock('../lib/db',()=>({get db(){return fixture.database;}}));
vi.mock('../lib/authorization',()=>({authenticatedUser:async()=>null}));
vi.mock('../lib/trials/pudge-chain',async original=>({...await original<object>(),pudgeAddress:async(value:string)=>value,pudgeBalance:fixture.balance}));
vi.mock('next/headers',()=>({cookies:async()=>({set:()=>{}}),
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
