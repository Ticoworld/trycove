import {Address} from '@ckb-ccc/core';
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
import {GET,POST} from '../app/trials/rooms/[packId]/sessions/[sessionId]/wallet/requests/route';
import {GET as readStatus} from '../app/trials/rooms/[packId]/sessions/[sessionId]/status/route';
import {refusalText} from '../lib/trials/start-refusal';
import {keepPlace,UNUSED_PLACE_MS} from '../lib/trials/wallet-lease';
import {creation,creator,deadline} from './crowdcell-creation';
import {startGuidedTrial} from '../app/trials/rooms/[packId]/actions';

const fixture=vi.hoisted(()=>({database:null as unknown,balance:vi.fn(),tip:vi.fn(),visitor:null as AsyncLocalStorage<string>|null,cookies:new Map<string,string>()}));
// Some modules keep the database they were loaded with, so hand them one that always asks the fixture.
vi.mock('../lib/db',()=>({db:new Proxy({},{get:(_,key)=>{
  const value=Reflect.get(fixture.database as object,key);
  return typeof value==='function'?value.bind(fixture.database):value;
}})}));
vi.mock('../lib/authorization',()=>({authenticatedUser:async()=>null}));
vi.mock('../lib/trials/pudge-chain',async original=>({...await original<object>(),pudgeAddress:async(value:string)=>value,pudgeBalance:fixture.balance,pudgeTip:fixture.tip}));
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
const tap=(ip:string,key='')=>visitor.run(ip,()=>startGuidedTrial(draft.id,true,'',key));
/** The session, or null when the start was refused. */
const start=async(ip:string,key='')=>{const result=await tap(ip,key);return result&&'sessionId' in result?result:null;};
const refusal=async(ip:string,key='')=>{const result=await tap(ip,key);return result&&'refused' in result?result.refused:null;};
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
  const results=await Promise.all(ips.map(ip=>start(ip)));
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

const context=(sessionId:string)=>({params:Promise.resolve({packId:draft.id,sessionId})});
/** The session page's own regular check. */
const look=(sessionId:string)=>visitor.run(sessionId,()=>GET(new Request('https://trycove.example/'),context(sessionId)));
const status=async(sessionId:string,as=sessionId)=>(await visitor.run(as,()=>readStatus(new Request('https://trycove.example/'),context(sessionId)))).json();
const held=async(sessionId:string)=>(await database.select().from(schema.preparedResources).where(eq(schema.preparedResources.assignedSessionId,sessionId)))[0];
const expiry=async(sessionId:string)=>(await held(sessionId)).expiresAt!.getTime();
const expireIn=(sessionId:string,ms:number)=>database.update(schema.preparedResources).set({expiresAt:new Date(Date.now()+ms)})
  .where(eq(schema.preparedResources.assignedSessionId,sessionId));
const fund=(sessionId:string)=>database.update(schema.pudgeAllocations).set({state:'paid',payoutTx:'0x'+randomUUID().replaceAll('-','').repeat(2),outputIndex:0})
  .where(eq(schema.pudgeAllocations.sessionId,sessionId));
const near=(value:number,expected:number)=>expect(Math.abs(value-expected)).toBeLessThan(20_000);
const key=()=>randomUUID().replaceAll('-','').padEnd(43,'k');

it('keeps an unused place for 15 minutes after its tester was last seen',async()=>{
  const sessionId=await sessionOf('203.0.113.60');
  near(await expiry(sessionId),Date.now()+UNUSED_PLACE_MS);
  await expireIn(sessionId,120_000);
  await look(sessionId);
  near(await expiry(sessionId),Date.now()+UNUSED_PLACE_MS);
  await expireIn(sessionId,-1);
  await look(sessionId);
  expect(await expiry(sessionId)).toBeLessThan(Date.now());
  expect(await status(sessionId)).toEqual({state:'ended'});
});

it('keeps the wallet for the whole trial once the app asks to connect',async()=>{
  const sessionId=await sessionOf('203.0.113.61');
  await fund(sessionId);
  expect(await (await ask(sessionId,{action:'connect'})).json()).toEqual({state:'pending'});
  const [trial]=await database.select().from(schema.guidedTrialSessions).where(eq(schema.guidedTrialSessions.id,sessionId));
  const end=trial.startedAt.getTime()+draft.preparedResource!.allocationMinutes*60_000;
  expect(await expiry(sessionId)).toBe(end);
  await look(sessionId);
  expect(await expiry(sessionId)).toBe(end);
});

it('never reopens a trial that ended while its page was checking',async()=>{
  const sessionId=await sessionOf('203.0.113.62');
  await expireIn(sessionId,60_000);
  const resource=await held(sessionId);
  const [trial]=await database.select().from(schema.guidedTrialSessions).where(eq(schema.guidedTrialSessions.id,sessionId));
  expect(await endWalletSession(sessionId,database)).toBe('ended');
  await keepPlace(resource,trial,true,database);
  expect(await expiry(sessionId)).toBeLessThanOrEqual(Date.now());
});

it('returns the same trial when a browser asks again after losing the reply',async()=>{
  const ip='203.0.113.63',mine=key(),before=await count();
  const first=await start(ip,mine);
  expect(await start(ip,mine)).toEqual(first);
  expect((await start('203.0.113.64',mine))?.sessionId).toBe(first!.sessionId);
  expect(await refusal(ip,key())).toMatchObject({reason:'turn'});
  expect(await count()).toEqual({sessions:before.sessions+1,allocations:before.allocations+1});
  await endWalletSession(first!.sessionId,database);
  await age(TRIAL_RESOURCE_CLAIM_WINDOW_MS);
  const next=await start(ip,mine);
  expect(next).not.toBeNull();
  expect(next!.sessionId).not.toBe(first!.sessionId);
});

it('gives simultaneous taps from one browser one trial',async()=>{
  const mine=key(),before=await count();
  const results=await Promise.all(Array.from({length:4},()=>start('203.0.113.65',mine)));
  expect(new Set(results.map(result=>result?.sessionId)).size).toBe(1);
  expect((await count()).sessions).toBe(before.sessions+1);
},30_000);

it('says why a start was refused and when to come back',async()=>{
  const ids=[];
  for(const ip of ['203.0.113.70','203.0.113.71','203.0.113.72'])ids.push(await sessionOf(ip));
  await expireIn(ids[1],5*60_000-5000);
  expect(await refusal('203.0.113.73')).toEqual({reason:'full',places:3,waitMinutes:5});
  await age(3*60_000);
  expect(await refusal('203.0.113.70')).toEqual({reason:'turn',waitMinutes:7});
  await health(new Date(0));
  expect(await refusal('203.0.113.73')).toEqual({reason:'paused'});
  await health(new Date());
  await database.update(schema.pudgePools).set({hostedExpiresAt:new Date(0)});
  expect(await refusal('203.0.113.73')).toEqual({reason:'paused'});
  await database.update(schema.pudgePools).set({hostedExpiresAt:new Date(Date.now()+3_600_000)});
  await database.update(schema.preparedResources).set({expiresAt:new Date(0)});
  await database.update(schema.pudgePools).set({budgetCkb:494});
  try{expect(await refusal('203.0.113.73')).toMatchObject({reason:expect.stringMatching(/^(day|returning)$/)});}
  finally{await database.update(schema.pudgePools).set({budgetCkb:12350});}
  expect(refusalText({reason:'full',places:5,waitMinutes:12})).toBe('All 5 places are taken right now. Try again in about 12 minutes.');
  expect(refusalText({reason:'turn',waitMinutes:1})).toBe('A trial was just started on this internet connection. Try again in about 1 minute.');
  expect(refusalText({reason:'day',opensAt:'2026-12-30T00:00:00.000Z'},()=>'1:00 AM')).toBe('Today’s trials are all used. More open at 1:00 AM.');
});

it('tells only the browser that owns a trial whether it is still open',async()=>{
  const sessionId=await sessionOf('203.0.113.74'),other=await sessionOf('203.0.113.75');
  expect(await status(sessionId)).toEqual({state:'open'});
  expect(await status(sessionId,other)).toEqual({error:'Trial unavailable.'});
});

it('explains a campaign it cannot pay for before asking for approval, not after',async()=>{
  const getTip=fixture.tip;
  const sessionId=await sessionOf('198.51.100.90');
  await fund(sessionId);
  await database.update(schema.pudgeAllocations).set({address:new Address(creator,'ckt').toString()}).where(eq(schema.pudgeAllocations.sessionId,sessionId));
  await database.insert(schema.quotaCellApprovals).values({sessionId,kind:'connect',state:'approved'});
  const send=async(transaction=creation())=>{const answer=await ask(sessionId,{action:'payment',transaction:transaction.toHex()});return {status:answer.status,...await answer.json()};};
  getTip.mockResolvedValue(deadline-100n);
  expect(await send()).toMatchObject({status:400,error:expect.stringContaining('about two hours from now')});
  expect(await send(creation('众'.repeat(17)))).toMatchObject({status:400,error:expect.stringContaining('shorter title')});
  expect((await state(sessionId)).approval).toBeUndefined();
  getTip.mockResolvedValue(deadline-500n);
  expect(await send()).toMatchObject({status:200,state:'pending'});
  // The same request again is the one already waiting, however long the tester takes.
  getTip.mockResolvedValue(deadline-100n);
  expect(await send()).toMatchObject({status:200,state:'pending'});
  // A slow Pudge node never costs the tester a good campaign.
  await database.delete(schema.quotaCellApprovals).where(and(eq(schema.quotaCellApprovals.sessionId,sessionId),eq(schema.quotaCellApprovals.kind,'payment')));
  getTip.mockRejectedValue(new Error('timeout'));
  expect(await send()).toMatchObject({status:200,state:'pending'});
});
