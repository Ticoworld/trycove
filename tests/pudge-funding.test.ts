import {randomUUID} from 'node:crypto';
import {readdir, readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {eq} from 'drizzle-orm';
import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import * as schema from '../lib/schema';
import {createGuidedTrialStore} from '../lib/trials/guided-room-store';
import {saveTrialDraft,setTrialPackState} from '../lib/trials/trial-packs';
import {createPudgePool,enrollHostedPudgePool,hostedPudgeSlot,managePudgePool,reservePudge} from '../lib/trials/pudge-funding';
import type {db} from '../lib/db';
import {recordFiberReturn} from '../lib/trials/fiber-allocation';
import {recoverableWalletForSigning,reserveRecoverableWallet} from '../lib/trials/recoverable-wallet';
import {getPreparedResource} from '../lib/trials/prepared-resources';
import {crowdCellCampaignDraft} from '../lib/trials/crowdcell-campaign-room';

const fixture=vi.hoisted(()=>({database:null as unknown,balance:vi.fn(),verify:vi.fn()}));
vi.mock('../lib/db',()=>({get db(){return fixture.database;}}));
vi.mock('../lib/trials/pudge-chain',()=>({
  PUDGE_RPC_URL:'https://testnet.ckbapp.dev/',
  pudgeAddress:async (address:string)=>address, pudgeBalance:fixture.balance,
  verifyPudgeTransfer:fixture.verify,SHANNONS:100_000_000n,
}));

let pg: PGlite | undefined;
let database: typeof db;

beforeAll(async()=>{
  pg=new PGlite();
  await pg.waitReady;
  for (const name of (await readdir('migrations')).filter(name=>name.endsWith('.sql')).sort()) {
    await pg.exec(await readFile('migrations/'+name,'utf8'));
  }
  database=drizzle(pg,{schema}) as unknown as typeof db;
  fixture.database=database;
},120000);

afterAll(async()=>{await pg?.close();},30000);

it('isolates anonymous CrowdCell sessions and reuses a single reservation under retries',async()=>{
  const poolId=randomUUID();
  const draft=crowdCellCampaignDraft('available');
  vi.stubEnv('TRYCOVE_MANAGED_WALLET_KEY','f'.repeat(64));
  vi.stubEnv('TRYCOVE_FUNDED_KHIE_PACKS',`${draft.id}|${poolId}|https://crowdcell.vercel.app|session|crowdcell-create|1`);
  try {
    await database.insert(schema.projects).values({id:draft.productId,name:'CrowdCell',description:'Fixture',sourceUrl:'',
      revision:'fixture',observedAt:new Date(),registryState:'published'});
    await saveTrialDraft(draft,database,undefined,{requestContext:'organizer'});
    await setTrialPackState(draft.id,1,'published',database);
    await database.insert(schema.pudgePools).values({id:poolId,packId:draft.id,packVersion:1,address:'campaign-pool',
      recoveryAddress:'owner',budgetCkb:988,allocationCkb:494,hostedExpiresAt:new Date(Date.now()+60000)});
    const store=createGuidedTrialStore(database);
    const first=await store.createSession(draft.id,true);
    const second=await store.createSession(draft.id,true);
    const chain={pudgeAddress:async (value:string)=>value,pudgeBalance:async()=>988n*100_000_000n};
    expect(await store.loadSession(first.sessionId,second.accessToken)).toBeNull();
    await expect(reserveRecoverableWallet(first.sessionId,second.accessToken,database,chain)).resolves.toBe(false);
    await expect(reserveRecoverableWallet(first.sessionId,first.accessToken,database,chain)).rejects.toMatchObject({refusal:{reason:'paused'}});
    await database.insert(schema.trialWalletRecoveryHealth).values({poolId,checkedAt:new Date(Date.now()-71*60_000)});
    await expect(reserveRecoverableWallet(first.sessionId,first.accessToken,database,chain)).rejects.toMatchObject({refusal:{reason:'paused'}});
    await database.update(schema.trialWalletRecoveryHealth).set({checkedAt:new Date()}).where(eq(schema.trialWalletRecoveryHealth.poolId,poolId));
    await expect(reserveRecoverableWallet(first.sessionId,first.accessToken,database,chain)).resolves.toBe(true);
    await expect(reserveRecoverableWallet(first.sessionId,first.accessToken,database,chain)).resolves.toBe(true);
    await expect(reserveRecoverableWallet(second.sessionId,second.accessToken,database,chain)).rejects.toMatchObject({refusal:{reason:'full'}});
    const allocations=await database.select().from(schema.pudgeAllocations).where(eq(schema.pudgeAllocations.poolId,poolId));
    expect(allocations).toMatchObject([{sessionId:first.sessionId,testerId:null,state:'reserved',amountCkb:494}]);
    const [identity]=await database.select().from(schema.recoverableTrialWallets)
      .where(eq(schema.recoverableTrialWallets.sessionId,first.sessionId));
    expect(identity.transactionPolicy).toBe('crowdcell-create');
    await expect(recoverableWalletForSigning(identity.resourceId,database)).resolves.toBeNull();
  } finally {vi.unstubAllEnvs();}
},30000);

it('reserves one ordinary identity per session and enables signing only after funding',async()=>{
  const projectId='recoverable-wallet-fixture',packId='recoverable-wallet-trial',userId=randomUUID(),poolId=randomUUID();
  const poolAddress='ckt1'+'a'.repeat(54);
  vi.stubEnv('TRYCOVE_MANAGED_WALLET_KEY','f'.repeat(64));
  vi.stubEnv('TRYCOVE_RECOVERABLE_WALLET_PROFILES',JSON.stringify({[packId]:{poolId,origin:'https://example.org'}}));
  try {
    await database.insert(schema.appUsers).values({id:userId});
    await database.insert(schema.projects).values({id:projectId,name:'Funding fixture',description:'Fixture',sourceUrl:'',
      revision:'fixture',observedAt:new Date(),registryState:'published'});
    await saveTrialDraft({id:packId,productId:projectId,description:'Funding fixture',
      application:{name:'External fixture',url:'https://example.org/app',network:'Pudge',version:'fixture'},
      readiness:{wallet:'mobile-wallet',devices:['mobile'],availability:'available',pudge:true,
        expectedTransfer:{address:poolAddress,shannons:'6100000000'}},
      preparedResource:{description:'Recoverable test wallet',walletOnly:true,allocationMinutes:30},
      request:{kind:'builder-declared',text:'Test the wallet'},tasks:[{id:'one',title:'Check',instructions:'Check',observe:['Observe']}],
      safety:['Fixture only'],prerequisites:[]},database);
    await setTrialPackState(packId,1,'published',database);
    await database.insert(schema.pudgePools).values({id:poolId,packId,packVersion:1,address:poolAddress,
      recoveryAddress:'recovery',budgetCkb:123,allocationCkb:123,hostedExpiresAt:new Date(Date.now()+60000)});
    const created=await createGuidedTrialStore(database).createSession(packId,true,userId);
    const chain={pudgeAddress:async (value:string)=>value,pudgeBalance:async()=>123n*100_000_000n};
    expect(await reserveRecoverableWallet(created.sessionId,'wrong',database,chain)).toBe(false);
    await expect(reservePudge({sessionId:created.sessionId,token:created.accessToken,userId,address:'external'},database,chain))
      .rejects.toThrow('prepared trial wallet');
    await expect(reserveRecoverableWallet(created.sessionId,created.accessToken,database,chain)).resolves.toBe(true);
    await expect(reserveRecoverableWallet(created.sessionId,created.accessToken,database,chain)).resolves.toBe(true);
    const [record]=await database.select().from(schema.recoverableTrialWallets)
      .where(eq(schema.recoverableTrialWallets.sessionId,created.sessionId));
    expect(record.sealedKey).not.toMatch(/^0x/);
    expect(await getPreparedResource(created.sessionId,packId,created.accessToken,database)).toMatchObject({assigned:null,pending:true});
    expect(await recoverableWalletForSigning(record.resourceId,database)).toBeNull();
    await database.update(schema.pudgeAllocations).set({state:'paid',payoutTx:'fixture-payout'})
      .where(eq(schema.pudgeAllocations.sessionId,created.sessionId));
    expect(await getPreparedResource(created.sessionId,packId,created.accessToken,database)).toMatchObject({assigned:{id:record.resourceId}});
    expect((await recoverableWalletForSigning(record.resourceId,database))?.privateKey).toMatch(/^0x[0-9a-f]{64}$/);
    await database.update(schema.recoverableTrialWallets).set({retiredAt:new Date()})
      .where(eq(schema.recoverableTrialWallets.resourceId,record.resourceId));
    expect(await recoverableWalletForSigning(record.resourceId,database)).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
},30000);

it('authorizes and caps allocations, reconciles proofs, and closes before recovery',async()=>{
  try {
    const [owner,tester,second,third]=Array.from({length:4},()=>randomUUID());
    const projectId='funding-fixture',packId='funding-trial';
    await database.insert(schema.appUsers).values([owner,tester,second,third].map(id=>({id})));
    await database.insert(schema.projects).values({id:projectId,name:'Funding fixture',description:'Fixture',sourceUrl:'',
      revision:'fixture',observedAt:new Date(),registryState:'published'});
    await database.insert(schema.projectMemberships).values({projectId,userId:owner,role:'owner'});
    await saveTrialDraft({id:packId,productId:projectId,description:'Fixture trial',
      application:{name:'Fixture',url:'https://example.org',network:'Pudge',version:'fixture'},
      request:{kind:'builder-declared',text:'Fixture test'},tasks:[{id:'one',title:'Check',instructions:'Check',observe:['Observe']}],
      safety:['Fixture only'],prerequisites:[]},database);
    await setTrialPackState(packId,1,'published',database);
    const config={projectId,packId,version:1,address:'pool',recoveryAddress:'recovery',budgetCkb:122,allocationCkb:61};
    await expect(createPudgePool({...config,userId:tester})).rejects.toThrow('permission');
    await createPudgePool({...config,userId:owner});
    const [pool]=await database.select().from(schema.pudgePools).where(eq(schema.pudgePools.packId,packId));
    const store=createGuidedTrialStore(database);
    const a=await store.createSession(packId,true),b=await store.createSession(packId,true),c=await store.createSession(packId,true);
    fixture.balance.mockResolvedValue(122n*100_000_000n);
    const first={sessionId:a.sessionId,token:a.accessToken,userId:tester,address:'tester-one'};
    await expect(reservePudge({...first,token:'invalid'})).rejects.toThrow('active session');
    await database.update(schema.guidedTrialSessions).set({startedAt:new Date(Date.now()-86_400_001)})
      .where(eq(schema.guidedTrialSessions.id,c.sessionId));
    await expect(reservePudge({sessionId:c.sessionId,token:c.accessToken,userId:third,address:'tester-three'})).rejects.toThrow('expired');
    await database.update(schema.guidedTrialSessions).set({startedAt:new Date()}).where(eq(schema.guidedTrialSessions.id,c.sessionId));
    await Promise.all([reservePudge(first),reservePudge(first)]);
    vi.stubEnv('TRYCOVE_TRIAL_ADMISSIONS_PAUSED','1');
    try {
      await expect(reservePudge(first)).resolves.toBeUndefined();
      await expect(reservePudge({sessionId:b.sessionId,token:b.accessToken,userId:second,address:'tester-two'}))
        .rejects.toThrow('New funding requests are paused');
    } finally {
      vi.unstubAllEnvs();
    }
    await reservePudge({sessionId:b.sessionId,token:b.accessToken,userId:second,address:'tester-two'});
    await expect(reservePudge({sessionId:c.sessionId,token:c.accessToken,userId:third,address:'tester-three'})).rejects.toThrow('cap');
    const manage={projectId,userId:owner,poolId:pool.id,sessionId:a.sessionId,hash:'payout',index:0};
    await database.update(schema.pudgeAllocations).set({signedPayout:'fixture'}).where(eq(schema.pudgeAllocations.sessionId,a.sessionId));
    await expect(database.update(schema.pudgeAllocations).set({signedPayout:'different'}).where(eq(schema.pudgeAllocations.sessionId,b.sessionId))).rejects.toThrow();
    await expect(managePudgePool({...manage,operation:'cancel'})).rejects.toThrow('reconcile');
    await expect(managePudgePool({...manage,operation:'pay'})).rejects.toThrow('reconcile');
    await database.update(schema.pudgeAllocations).set({signedPayout:null}).where(eq(schema.pudgeAllocations.sessionId,a.sessionId));
    await expect(managePudgePool({...manage,operation:'close'})).rejects.toThrow('pending');
    fixture.verify.mockRejectedValueOnce(new Error('invalid proof'));
    await expect(managePudgePool({...manage,operation:'pay'})).rejects.toThrow('invalid proof');
    fixture.verify.mockResolvedValue(undefined);
    await managePudgePool({...manage,operation:'pay'});
    const returned = {sessionId:a.sessionId,packId,token:a.accessToken,userId:tester,hash:`0x${'12'.repeat(32)}`};
    const verifyReturn = vi.fn().mockResolvedValue({capacity:6_000_000_000n,fee:1000n});
    await expect(recordFiberReturn({...returned,userId:second},database,verifyReturn)).rejects.toThrow('belongs');
    await expect(recordFiberReturn({...returned,token:'invalid'},database,verifyReturn)).rejects.toThrow('private trial');
    vi.stubEnv('TRYCOVE_TRIAL_ADMISSIONS_PAUSED','1');
    try {
      await expect(recordFiberReturn(returned,database,verifyReturn)).resolves.toBe('6000000000');
    } finally {
      vi.unstubAllEnvs();
    }
    await expect(recordFiberReturn(returned,database,verifyReturn)).resolves.toBe('6000000000');
    expect(verifyReturn).toHaveBeenCalledTimes(1);
    expect(verifyReturn).toHaveBeenCalledWith(expect.objectContaining({from:first.address,to:config.address,maxFee:1_000_000n}));
    await expect(recordFiberReturn({...returned,hash:`0x${'23'.repeat(32)}`},database,verifyReturn)).rejects.toThrow('already');
    await managePudgePool({...manage,sessionId:b.sessionId,operation:'cancel'});
    await managePudgePool({...manage,operation:'close'});
    fixture.balance.mockResolvedValue(1n);
    await expect(managePudgePool({...manage,hash:'sweep',operation:'recover'})).rejects.toThrow('remain');
    fixture.balance.mockResolvedValue(0n);
    await managePudgePool({...manage,hash:'sweep',operation:'recover'});
    expect((await database.select().from(schema.pudgePools).where(eq(schema.pudgePools.id,pool.id)))[0].recoveryTx).toBe('sweep');
    expect((await database.select().from(schema.pudgeAllocations).where(eq(schema.pudgeAllocations.poolId,pool.id)))
      .map(row=>row.state).sort()).toEqual(['cancelled','paid']);
    const slot={poolId:randomUUID(),projectId,address:'hosted',recoveryAddress:'recovery-hosted',maxBudgetCkb:122,maxAllocationCkb:61,
      expiresAt:new Date(Date.now()+3600000).toISOString()};
    vi.stubEnv('TRYCOVE_PUDGE_ENROLLMENT_SLOT',JSON.stringify(slot));
    expect(hostedPudgeSlot('another-project')).toBeNull();
    await saveTrialDraft({id:'hosted-trial',productId:projectId,description:'Hosted fixture',
      application:{name:'Fixture',url:'https://example.org',network:'Pudge',version:'fixture'},
      request:{kind:'builder-declared',text:'Fixture test'},tasks:[{id:'one',title:'Check',instructions:'Check',observe:['Observe']}],
      safety:['Fixture only'],prerequisites:[]},database);
    await setTrialPackState('hosted-trial',1,'published',database);
    vi.stubEnv('TRYCOVE_FIBER_TRIAL_PACK','hosted-trial');
    const enrollment={projectId,userId:owner,packId:'hosted-trial',version:1,budgetCkb:122,allocationCkb:61};
    fixture.balance.mockResolvedValue(122n*100_000_000n);
    await expect(enrollHostedPudgePool({...enrollment,budgetCkb:123})).rejects.toThrow('limits');
    await expect(enrollHostedPudgePool({...enrollment,userId:tester})).rejects.toThrow('permission');
    await expect(enrollHostedPudgePool(enrollment)).rejects.toThrow('dedicated balance');
    fixture.balance.mockResolvedValue(183n*100_000_000n);
    await enrollHostedPudgePool(enrollment);
    const [hosted]=await database.select().from(schema.pudgePools).where(eq(schema.pudgePools.id,slot.poolId));
    expect(hosted.hostedExpiresAt?.toISOString()).toBe(slot.expiresAt);
    expect(hosted.address).toBe(slot.address);
    expect(hosted.changeReserveCkb).toBe(61);
    await expect(enrollHostedPudgePool(enrollment)).rejects.toThrow();
    const session=await store.createSession('hosted-trial',true);
    const request={sessionId:session.sessionId,token:session.accessToken,userId:third,address:'hosted-tester'};
    await expect(reservePudge(request)).rejects.toThrow('assigned Fiber browser wallet');
    await reservePudge({...request,fiberPackId:'hosted-trial'});
    const hostedManage={...manage,poolId:slot.poolId,sessionId:session.sessionId};
    await expect(managePudgePool({...hostedManage,userId:tester,operation:'revoke'})).rejects.toThrow('permission');
    await expect(managePudgePool({...hostedManage,projectId:'another-project',operation:'revoke'})).rejects.toThrow('permission');
    await managePudgePool({...hostedManage,operation:'revoke'});
    const another=await store.createSession('hosted-trial',true);
    await expect(reservePudge({...request,fiberPackId:'hosted-trial',sessionId:another.sessionId,token:another.accessToken,userId:second,address:'another-tester'})).rejects.toThrow('unavailable');
    await database.update(schema.pudgeAllocations).set({signedPayout:'fixture'}).where(eq(schema.pudgeAllocations.sessionId,session.sessionId));
    await expect(managePudgePool({...hostedManage,operation:'cancel'})).rejects.toThrow('reconcile');
    await database.update(schema.pudgeAllocations).set({signedPayout:null}).where(eq(schema.pudgeAllocations.sessionId,session.sessionId));
    await managePudgePool({...hostedManage,operation:'cancel'});
    await managePudgePool({...hostedManage,operation:'close'});
    fixture.balance.mockResolvedValue(0n);
    await managePudgePool({...hostedManage,operation:'recover',hash:'hosted-sweep'});
    expect(fixture.verify).toHaveBeenCalledWith(expect.objectContaining({from:slot.address,to:slot.recoveryAddress,index:0}));
  } finally {
    vi.unstubAllEnvs();
  }
},30000);
