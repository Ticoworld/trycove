import {describe,it,expect,vi} from 'vitest';
import {readFile} from 'node:fs/promises';
import {Transaction} from '@ckb-ccc/core';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {drizzle as pgDrizzle} from 'drizzle-orm/node-postgres';
import {Pool} from 'pg';
import * as schema from '../lib/schema';
import {db} from '../lib/db';
import {saveTrialDraft,setTrialPackState} from '../lib/trials/trial-packs';
import {createGuidedTrialStore} from '../lib/trials/guided-room-store';
import {claimPreparedResource,getPreparedResource,managedPocketRefusal} from '../lib/trials/prepared-resources';
import {trialOpen} from '../lib/trials/wallet-lease';
import {prepareResourceForSession} from '../lib/trials/prepared-entry';
import {consumeTrialResourceClaim,TRIAL_RESOURCE_CLAIM_LIMIT,TRIAL_RESOURCE_CLAIM_WINDOW_MS} from '../lib/trials/resource-claim-throttle';
import {issuePlaygroundHandoff,redeemPlaygroundHandoff} from '../lib/trials/playground-handoffs';
import {readManagedWallet,sealManagedWallet} from '../lib/trials/managed-pocket-wallet';
import {reserveRoomPocket} from '../experiments/khie-repro/room-pocket-inventory';
import {matchesQuotaCellCapability,quotaCellHandoffUrl} from '../lib/trials/public-quota-cell';
import {readApprovalRoom as readQuotaCellApproval,decideApproval,postReceiverRequest} from '../app/api/quota-cell/wallet/handlers';

const roomCookie=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',async importOriginal=>({
 ...await importOriginal<typeof import('next/headers')>(),
 cookies:async()=>({get:()=>({value:roomCookie.token})}),
}));

describe('prepared trial resources',()=>{
 it('authorizes sessions, assigns exclusively, resumes and expires without putting access in receipts',async()=>{
  const url=process.env.TRYCOVE_ADMISSION_TEST_DATABASE;
  if(url&&(new URL(url).pathname!=='/trycove_admission_pass_a'||new URL(url).searchParams.get('sslmode')!=='verify-full'))
   throw new Error('Admission tests require the dedicated TLS test database.');
  const local=url?undefined:new PGlite();
  const remote=url?new Pool({connectionString:url,max:4,connectionTimeoutMillis:30000}):undefined;
  const client=local??{exec:(query:string)=>remote!.query(query),close:()=>remote!.end()};
  try {
   const names=['initial','connections','footprints','intelligence','trial_evidence','project_repositories','signal_intents','candidate_lifecycle','need_items','need_taxonomy','need_lineage_and_decisions','opportunity_qualification','opportunity_prior_work_reconciliations','external_source_snapshots','guided_trial_rooms','devrel_handoffs','trial_packs'];
   for(let i=0;i<names.length;i++)await client.exec(await readFile(`migrations/${String(i+1).padStart(4,'0')}_${names[i]}.sql`,'utf8'));
   await client.exec(await readFile('migrations/0022_prepared_resources.sql','utf8'));
   await client.exec(await readFile('migrations/0023_single_use_identities.sql','utf8'));
   await client.exec(await readFile('migrations/0024_playground_handoffs.sql','utf8'));
   await client.exec(await readFile('migrations/0025_playground_application.sql','utf8'));
   await client.exec(await readFile('migrations/0026_trial_resource_claim_limits.sql','utf8'));
   await client.exec(await readFile('migrations/0027_shared_resource_launch_urls.sql','utf8'));
   await client.exec(await readFile('migrations/0035_managed_quota_cell_wallets.sql','utf8'));
   await client.exec(await readFile('migrations/0038_managed_quota_cell_admissions.sql','utf8'));
   await client.exec(await readFile('migrations/0039_trial_account_owners.sql','utf8'));
   await client.exec(await readFile('migrations/0040_quota_cell_approvals.sql','utf8'));
   await client.exec(await readFile('migrations/0018_identity.sql','utf8'));
   await client.exec(await readFile('migrations/0028_builder_registry.sql','utf8'));
  await client.exec(await readFile('migrations/0029_structured_trial_evidence.sql','utf8'));
   await client.exec("INSERT INTO projects(id,name,description,source_url,revision,observed_at) VALUES ('p','Product','','https://example.com','r',now())");
   const database=(local?drizzle(local,{schema}):pgDrizzle(remote!,{schema})) as unknown as typeof db;
   const throttleNow=new Date('2026-11-27T12:00:00.000Z'),throttleSecret='claim-throttle-secret-'.padEnd(40,'x');
   for(let i=0;i<TRIAL_RESOURCE_CLAIM_LIMIT;i++)expect(await consumeTrialResourceClaim('203.0.113.9','resource-room',throttleSecret,database,throttleNow)).toBe(true);
   expect(await consumeTrialResourceClaim('203.0.113.9','resource-room',throttleSecret,database,throttleNow)).toBe(false);
   expect(await consumeTrialResourceClaim('203.0.113.10','resource-room',throttleSecret,database,throttleNow)).toBe(true);
   expect(await consumeTrialResourceClaim('203.0.113.9','another-room',throttleSecret,database,throttleNow)).toBe(true);
   expect(await consumeTrialResourceClaim('203.0.113.9','resource-room',throttleSecret,database,new Date(throttleNow.getTime()+TRIAL_RESOURCE_CLAIM_WINDOW_MS))).toBe(true);
   expect(JSON.stringify(await database.select().from(schema.trialResourceClaimLimits))).not.toContain('203.0.113.9');
   await saveTrialDraft({id:'resource-room',productId:'p',description:'A trial',prerequisites:[],request:{kind:'builder-declared',text:'Try it'},application:{name:'App',url:'https://example.com',network:'test',version:'1'},tasks:[{id:'one',title:'Try',instructions:'Try it',observe:['Observe']}],safety:['No keys'],preparedResource:{description:'An environment',allocationMinutes:60}},database);
   await setTrialPackState('resource-room',1,'published',database);
   const store=createGuidedTrialStore(database);
   const automaticPack={id:'automatic-room',productId:'p',description:'Prepared application trial',prerequisites:[],
    request:{kind:'builder-declared' as const,text:'Try it'},application:{name:'App',url:'https://example.com',network:'test',version:'1'},
    tasks:[{id:'one',title:'Try',instructions:'Try it',observe:['Observe']}],safety:['No keys'],
    preparedResource:{description:'An environment',allocationMinutes:30,assignOnStart:true}};
   await saveTrialDraft(automaticPack,database);
   await setTrialPackState(automaticPack.id,1,'published',database);
   await database.insert(schema.preparedResources).values({id:'start-item',packId:automaticPack.id,packVersion:1,
    label:'Prepared environment',kind:'environment',launchUrl:'https://example.com/start'});
   const automatic=await store.createSession(automaticPack.id,true);
   const loaded=await store.loadSession(automatic.sessionId,automatic.accessToken);
   const incoming=new Headers({'x-nf-client-connection-ip':'203.0.113.73','x-vercel-forwarded-for':'203.0.113.73'});
   vi.stubEnv('TRYCOVE_CLAIM_THROTTLE_SECRET',throttleSecret);
   try {
    await expect(prepareResourceForSession(loaded!,'invalid',incoming,database,'start')).resolves.not.toBe('');
    await expect(prepareResourceForSession(loaded!,automatic.accessToken,incoming,database,'start')).resolves.toBe('');
    await expect(prepareResourceForSession(loaded!,automatic.accessToken,incoming,database,'start')).resolves.toBe('');
    expect((await getPreparedResource(automatic.sessionId,automaticPack.id,automatic.accessToken,database))?.assigned?.id).toBe('start-item');
    const manual=await store.createSession('resource-room',true);
    const manualTrial=await store.loadSession(manual.sessionId,manual.accessToken);
    await expect(prepareResourceForSession(manualTrial!,manual.accessToken,incoming,database,'start')).resolves.not.toBe('');
    const walletPack={...automaticPack,id:'wallet-only-room',
     readiness:{devices:['desktop'],wallet:'mobile-wallet',availability:'available',pudge:true,
      expectedTransfer:{address:'ckt1'+'a'.repeat(40),shannons:'6100000000'}},
     preparedResource:{...automaticPack.preparedResource,walletOnly:true}};
    await saveTrialDraft(walletPack,database);
    await setTrialPackState(walletPack.id,1,'published',database);
    const walletSession=await store.createSession(walletPack.id,true);
    await database.insert(schema.preparedResources).values([
     {id:'no-signer',packId:walletPack.id,packVersion:1,label:'No signer',kind:'identity',launchUrl:'https://example.com/'},
     {id:'wrong-app',packId:walletPack.id,packVersion:1,label:'Other app',kind:'identity',launchUrl:'https://example.net/'},
     {id:'trial-signer',packId:walletPack.id,packVersion:1,label:'Ready',kind:'identity',launchUrl:'https://example.com/'},
    ]);
    const key='0x'+'01'.repeat(32);
    vi.stubEnv('TRYCOVE_TEMPORARY_WALLET_KEYS',JSON.stringify({'wrong-app':key}));
    expect((await getPreparedResource(walletSession.sessionId,walletPack.id,walletSession.accessToken,database))?.available).toBe(false);
    vi.stubEnv('TRYCOVE_TEMPORARY_WALLET_KEYS',JSON.stringify({'wrong-app':key,'trial-signer':key}));
    expect((await claimPreparedResource(walletSession.sessionId,walletPack.id,walletSession.accessToken,database))?.id).toBe('trial-signer');
   } finally {vi.unstubAllEnvs();}
   const one=await store.createSession('resource-room',true),two=await store.createSession('resource-room',true);
   await database.insert(schema.preparedResources).values({id:'r1',packId:'resource-room',packVersion:1,label:'Environment',kind:'environment',launchUrl:'https://example.com/private'});
   expect(await claimPreparedResource(one.sessionId,'resource-room','bad',database)).toBeNull();
   const claims=await Promise.all([claimPreparedResource(one.sessionId,'resource-room',one.accessToken,database),claimPreparedResource(two.sessionId,'resource-room',two.accessToken,database)]);
   expect(claims.filter(Boolean)).toHaveLength(1);
   const winner=claims[0]?one:two, loser=claims[0]?two:one;
   expect(await getPreparedResource(winner.sessionId,'resource-room','bad',database)).toBeNull();
   expect((await getPreparedResource(winner.sessionId,'resource-room',winner.accessToken,database))?.assigned?.id).toBe('r1');
   expect((await getPreparedResource(loser.sessionId,'resource-room',loser.accessToken,database))?.available).toBe(false);
   expect((await store.loadSession(winner.sessionId,winner.accessToken))?.latestReceipt?.receipt).not.toContain('example.com/private');
   await client.exec("UPDATE prepared_resources SET expires_at=now()-interval '1 second' WHERE id='r1'");
   expect((await getPreparedResource(winner.sessionId,'resource-room',winner.accessToken,database))?.assigned).toBeNull();
   expect((await getPreparedResource(winner.sessionId,'resource-room',winner.accessToken,database))?.expired).toBe(true);
   expect(await claimPreparedResource(loser.sessionId,'resource-room',loser.accessToken,database)).toBeNull();
   await client.exec("UPDATE prepared_resources SET enabled=true, assigned_session_id=NULL, expires_at=NULL WHERE id='r1'");
   expect((await claimPreparedResource(loser.sessionId,'resource-room',loser.accessToken,database))?.id).toBe('r1');
   const third=await store.createSession('resource-room',true), fourth=await store.createSession('resource-room',true);
   await database.insert(schema.preparedResources).values({id:'r2',packId:'resource-room',packVersion:1,label:'Identity',kind:'identity',launchUrl:'https://example.com/identity'});
   expect((await claimPreparedResource(third.sessionId,'resource-room',third.accessToken,database))?.retired).toBe(true);
   expect(await issuePlaygroundHandoff(third.sessionId,'resource-room','invalid','https://example.com',database)).toBeNull();
   expect(await issuePlaygroundHandoff(third.sessionId,'resource-room',third.accessToken,'https://wrong.example',database)).toBeNull();
   const issued=await issuePlaygroundHandoff(third.sessionId,'resource-room',third.accessToken,'https://example.com',database);
   expect(issued).toBeTruthy();
   const replacement=await issuePlaygroundHandoff(third.sessionId,'resource-room',third.accessToken,'https://example.com',database);
   expect(replacement).toBeTruthy();
   const secret='a'.repeat(40);
   expect(await redeemPlaygroundHandoff(issued!.token,'https://example.com',secret,secret,database)).toBeNull();
   expect(await redeemPlaygroundHandoff(replacement!.token,'https://example.com',secret,secret,database)).toMatchObject({resourceId:'r2'});
   const resumed=await issuePlaygroundHandoff(third.sessionId,'resource-room',third.accessToken,'https://example.com',database);
   expect(resumed).toBeTruthy();
   expect(await redeemPlaygroundHandoff(issued!.token,'https://wrong.example',secret,secret,database)).toBeNull();
   expect(await redeemPlaygroundHandoff(issued!.token,'https://example.com','wrong',secret,database)).toBeNull();
   expect(await redeemPlaygroundHandoff(resumed!.token,'https://example.com',secret,secret,database)).toMatchObject({resourceId:'r2'});
   expect(await redeemPlaygroundHandoff(resumed!.token,'https://example.com',secret,secret,database)).toBeNull();
   for (const appId of ['fixture-a','fixture-b']) {
    process.env.TRYCOVE_PLAYGROUND_APPLICATIONS=JSON.stringify({'fixture-a':{origin:'https://example.com',secret:'x'.repeat(40)},'fixture-b':{origin:'https://example.com',secret:'x'.repeat(40)}});
    const room=`room-${appId}`;
    await saveTrialDraft({id:room,productId:'p',description:'Fixture',prerequisites:[],request:{kind:'builder-declared',text:'Try'},application:{name:appId,url:'https://example.com',network:'test',version:'1'},tasks:[{id:'one',title:'Try',instructions:'Try',observe:['Observe']}],safety:['Test'],preparedResource:{description:'Access',allocationMinutes:10,applicationId:appId}},database);
    await setTrialPackState(room,1,'published',database);
    const session=await store.createSession(room,true);
    await database.insert(schema.preparedResources).values({id:`resource-${appId}`,packId:room,packVersion:1,label:'Fixture',kind:'identity',launchUrl:`https://example.com/${appId}`});
    expect(await claimPreparedResource(session.sessionId,room,session.accessToken,database)).toBeNull();
    await database.update(schema.preparedResources).set({providerReady:true}).where((await import('drizzle-orm')).eq(schema.preparedResources.id,`resource-${appId}`));
    expect(await claimPreparedResource(session.sessionId,room,session.accessToken,database,async()=>false)).toBeNull();
    await database.update(schema.preparedResources).set({providerReady:true}).where((await import('drizzle-orm')).eq(schema.preparedResources.id,`resource-${appId}`));
    await claimPreparedResource(session.sessionId,room,session.accessToken,database,async()=>true);
    const other=appId==='fixture-a'?'fixture-b':'fixture-a';
    expect(await issuePlaygroundHandoff(session.sessionId,room,session.accessToken,'https://example.com',database,other)).toBeNull();
    const ticket=await issuePlaygroundHandoff(session.sessionId,room,session.accessToken,'https://example.com',database,appId);
    expect(ticket).toBeTruthy();
    expect(await redeemPlaygroundHandoff(ticket!.token,'https://example.com',secret,secret,database,other)).toBeNull();
    expect(await redeemPlaygroundHandoff(ticket!.token,'https://example.com',secret,secret,database,appId)).toMatchObject({resourceId:`resource-${appId}`});
   }
   const fifth=await store.createSession('resource-room',true);
   await database.insert(schema.preparedResources).values({id:'r3',packId:'resource-room',packVersion:1,label:'Second identity',kind:'identity',launchUrl:'https://example.com/identity-two'});
   expect((await claimPreparedResource(fifth.sessionId,'resource-room',fifth.accessToken,database))?.id).toBe('r3');
   const expired=await issuePlaygroundHandoff(fifth.sessionId,'resource-room',fifth.accessToken,'https://example.com',database);
   expect(expired).toBeTruthy();
   expect(JSON.stringify(await database.select().from(schema.playgroundHandoffs))).not.toContain(expired!.token);
   await client.exec("UPDATE playground_handoffs SET expires_at=now()-interval '1 second' WHERE resource_id='r3'");
   expect(await redeemPlaygroundHandoff(expired!.token,'https://example.com',secret,secret,database)).toBeNull();
   expect(await issuePlaygroundHandoff(fifth.sessionId,'resource-room',fifth.accessToken,'https://example.com',database)).toBeTruthy();
   await client.exec("UPDATE prepared_resources SET expires_at=now()-interval '1 second' WHERE id='r2'");
   expect(await claimPreparedResource(third.sessionId,'resource-room',third.accessToken,database)).toBeNull();
   expect(await issuePlaygroundHandoff(third.sessionId,'resource-room',third.accessToken,'https://example.com',database)).toBeNull();
   expect(await claimPreparedResource(fourth.sessionId,'resource-room',fourth.accessToken,database)).toBeNull();
   const identity=await database.select().from(schema.preparedResources).where((await import('drizzle-orm')).eq(schema.preparedResources.id,'r2'));
   expect(identity[0]).toMatchObject({retired:true,enabled:false});
   await store.finishSession({sessionId:loser.sessionId,accessToken:loser.accessToken});
   expect(await claimPreparedResource(loser.sessionId,'resource-room',loser.accessToken,database)).toBeNull();
   const carryDefinition={id:'carry-room',productId:'p',description:'Carry room',prerequisites:[],request:{kind:'builder-declared' as const,text:'Try'},application:{name:'App',url:'https://example.com/app',network:'test',version:'1'},tasks:[{id:'one',title:'Try',instructions:'Try',observe:['Observe']}],safety:['Test'],preparedResource:{description:'Access',allocationMinutes:30}};
   await saveTrialDraft(carryDefinition,database);await setTrialPackState('carry-room',1,'published',database);
   const carrySession=await store.createSession('carry-room',true);
   await database.insert(schema.preparedResources).values([
    {id:'carry-unused',packId:'carry-room',packVersion:1,label:'Unused',kind:'identity',launchUrl:'https://example.com/carry-unused'},
    {id:'carry-active',packId:'carry-room',packVersion:1,label:'Active',kind:'environment',launchUrl:'https://example.com/carry-active',assignedSessionId:carrySession.sessionId,expiresAt:new Date(Date.now()+60000)},
    {id:'carry-retired',packId:'carry-room',packVersion:1,label:'Retired',kind:'identity',launchUrl:'https://example.com/carry-retired',retired:true,enabled:false},
   ]);
   await saveTrialDraft({...carryDefinition,tasks:[{...carryDefinition.tasks[0],instructions:'Updated room instructions'}]},database,undefined,{mode:'edit'});
   await setTrialPackState('carry-room',2,'published',database);
   const carried=await database.select().from(schema.preparedResources).where((await import('drizzle-orm')).eq(schema.preparedResources.packId,'carry-room'));
   expect(carried.find(resource=>resource.id==='carry-unused')?.packVersion).toBe(2);
   expect(carried.find(resource=>resource.id==='carry-active')?.packVersion).toBe(1);
   expect(carried.find(resource=>resource.id==='carry-retired')?.packVersion).toBe(1);
   const managed='managed-pocket-room';
   vi.stubEnv('TRYCOVE_MANAGED_QUOTA_CELL_PACK',managed);
   vi.stubEnv('TRYCOVE_MANAGED_WALLET_KEY','5'.repeat(64));
   await saveTrialDraft({...carryDefinition,id:managed,preparedResource:{...carryDefinition.preparedResource,applicationId:'quotacell-playground'}},database);
   await setTrialPackState(managed,1,'published',database);
   const left=await store.createSession(managed,true),right=await store.createSession(managed,true);
   const managedIds=['expected-one','expected-two'];
   await database.insert(schema.preparedResources).values([...managedIds,'unmanaged'].map(id=>({
    id,packId:managed,packVersion:1,label:'Pocket',kind:'identity',launchUrl:'https://example.com/app',providerReady:true,
   })));
   await database.insert(schema.managedQuotaCellWallets).values(managedIds.map((resourceId,index)=>({
    resourceId,pocket:'0x'+String(index+1).repeat(64),recipient:'0x'+'4'.repeat(40),
    sealedKey:sealManagedWallet(resourceId,'0x'+String(index+1).repeat(64)),delegateAddress:'delegate-'+index,
   })));
   vi.stubEnv('TRYCOVE_MANAGED_WALLET_KEY','6'.repeat(64));
   expect(await claimPreparedResource(left.sessionId,managed,left.accessToken,database)).toBeNull();
   vi.stubEnv('TRYCOVE_MANAGED_WALLET_KEY','5'.repeat(64));
   vi.stubEnv('TRYCOVE_QUOTA_CELL_CONCURRENT_ADMISSIONS','1');
   vi.stubEnv('TRYCOVE_QUOTA_CELL_DAILY_ADMISSIONS','1');
   const managedClaims=await Promise.all([left,right].map(item=>claimPreparedResource(item.sessionId,managed,item.accessToken,database)));
   expect(managedClaims.filter(Boolean)).toHaveLength(1);
   const managedWinner=managedClaims[0]?left:right,waiter=managedClaims[0]?right:left;
   expect((await claimPreparedResource(managedWinner.sessionId,managed,managedWinner.accessToken,database))?.id)
    .toBe(managedClaims.find(Boolean)?.id);
   expect(await getPreparedResource(right.sessionId,managed,left.accessToken,database)).toBeNull();
   vi.stubEnv('TRYCOVE_QUOTA_CELL_CONCURRENT_ADMISSIONS','2');
   expect(await claimPreparedResource(waiter.sessionId,managed,waiter.accessToken,database)).toBeNull();
   expect(await managedPocketRefusal(managed,database)).toMatchObject({reason:'day',places:1,opensAt:expect.stringMatching(/T00:00:00.000Z$/)});
   vi.stubEnv('TRYCOVE_QUOTA_CELL_DAILY_ADMISSIONS','2');
   expect(await managedPocketRefusal(managed,database)).toBeNull();
   vi.stubEnv('TRYCOVE_QUOTA_CELL_CONCURRENT_ADMISSIONS','1');
   const minutes=carryDefinition.preparedResource.allocationMinutes;
   const full=await managedPocketRefusal(managed,database);
   expect(full).toMatchObject({reason:'full',places:1});
   expect(Math.abs(full!.waitMinutes!-minutes)).toBeLessThanOrEqual(1);
   vi.stubEnv('TRYCOVE_QUOTA_CELL_CONCURRENT_ADMISSIONS','2');
   // A Pocket is retired as soon as it is handed out. Its tester can still pick the trial up again.
   expect(managedClaims.find(Boolean)!.retired).toBe(true);
   expect(await trialOpen((await store.loadSession(managedWinner.sessionId,managedWinner.accessToken))!,database)).toBe(true);
   expect(await trialOpen((await store.loadSession(waiter.sessionId,waiter.accessToken))!,database)).toBe(false);
   vi.stubEnv('TRYCOVE_CONTROLLED_FUNDING','1');
   vi.stubEnv('TRYCOVE_PUBLIC_QUOTA_CELL','1');
   vi.stubEnv('TRYCOVE_QUOTA_CELL_RECEIVER_ORIGIN','https://example.com');
   vi.stubEnv('TRYCOVE_QUOTA_CELL_DAILY_CAPITAL_CKB','797');
   expect(await claimPreparedResource(waiter.sessionId,managed,waiter.accessToken,database)).toBeNull();
   const assignment=managedClaims.find(Boolean)!;
   const handoff=new URL(quotaCellHandoffUrl(assignment,'0x'+'1'.repeat(64))!);
   const capability=new URLSearchParams(handoff.hash.slice(1)).get('trycoveWallet')!;
   expect(handoff.search).not.toContain(capability);
   expect(matchesQuotaCellCapability(assignment,handoff.origin,capability)).toBe(true);
   expect(matchesQuotaCellCapability({...assignment,assignedSessionId:waiter.sessionId},handoff.origin,capability)).toBe(false);
   expect(matchesQuotaCellCapability(assignment,'https://unrelated.example',capability)).toBe(false);
   const singleton=globalThis as typeof globalThis & {tcDb?:typeof db};
   const originalDatabase=singleton.tcDb;
   singleton.tcDb=database;
   try{
    const api='https://trycove.example/api/quota-cell/wallet';
    const query=new URLSearchParams({packId:managed,sessionId:managedWinner.sessionId});
    const connection={sessionId:managedWinner.sessionId,kind:'connect'};
    const receive=(origin:string,token:string,body:unknown=connection)=>postReceiverRequest(new Request(api,{method:'POST',
     headers:{origin,authorization:'Bearer '+token},body:JSON.stringify(body)}));
    const decide=(kind='connect',decision='approved',site='same-origin')=>decideApproval(new Request('http://internal.example/wallet/approvals',{method:'POST',
     headers:{origin:'https://trycove.example','sec-fetch-site':site},
     body:JSON.stringify({...connection,kind,packId:managed,decision})}));
    expect((await receive('https://unrelated.example',capability)).status).toBe(403);
    expect((await receive(handoff.origin,'x'.repeat(43))).status).toBe(403);
    expect(await (await receive(handoff.origin,capability)).json()).toEqual({state:'pending'});
    roomCookie.token=waiter.accessToken;
    expect((await readQuotaCellApproval(new Request(api+'?'+query))).status).toBe(403);
    expect((await decide()).status).toBe(403);
    roomCookie.token=managedWinner.accessToken;
    expect(await (await readQuotaCellApproval(new Request(api+'?'+query))).json())
     .toEqual({approvals:[{kind:'connect',state:'pending'}]});
    expect((await decide('connect','approved','cross-site')).status).toBe(403);
    expect((await decide()).status).toBe(200);
    expect((await decide()).status).toBe(409);
    expect(await (await receive(handoff.origin,capability)).json())
     .toMatchObject({state:'approved',address:expect.stringMatching(/^ckt/),publicKey:expect.stringMatching(/^0x/)});
    const wallet=await readManagedWallet(assignment.id,database);
    const output=(args:string)=>({capacity:6100000000n,lock:{args,hashType:'type' as const,codeHash:'0x'+'3'.repeat(64)}});
    const outputs=[output('0x'),output(wallet.pocket!),output(wallet.recipient!),output('0x')];
    const transaction=Transaction.from({outputs,outputsData:Array(4).fill('0x')}).toHex();
    const payment={...connection,kind:'payment',transaction};
    expect(await (await receive(handoff.origin,capability,payment)).json()).toEqual({state:'pending'});
    expect((await readQuotaCellApproval(new Request(api+'?'+query))).status).toBe(200);
    expect(await (await readQuotaCellApproval(new Request(api+'?'+query))).json()).toEqual({
     approvals:expect.arrayContaining([{kind:'connect',state:'approved'},{kind:'payment',state:'pending'}]),
    });
    roomCookie.token=waiter.accessToken;
    expect((await decide('payment','rejected')).status).toBe(403);
    roomCookie.token=managedWinner.accessToken;
    expect((await decide('payment','rejected')).status).toBe(200);
    expect(await (await receive(handoff.origin,capability,payment)).json()).toEqual({state:'rejected'});
   }finally{singleton.tcDb=originalDatabase;roomCookie.token='';}
   vi.stubEnv('TRYCOVE_QUOTA_CELL_DAILY_CAPITAL_CKB','1594');
   expect(managedIds).toContain((await claimPreparedResource(waiter.sessionId,managed,waiter.accessToken,database))?.id);
   const exhausted=await store.createSession(managed,true);
   expect(await claimPreparedResource(exhausted.sessionId,managed,exhausted.accessToken,database)).toBeNull();
   const oldDatabaseUrl=process.env.DATABASE_URL;
   process.env.DATABASE_URL=url??'fixture';
   try {
    vi.stubEnv('TRYCOVE_QUOTA_CELL_TERMINAL_BUDGET_CKB','402');
    vi.stubEnv('TRYCOVE_QUOTA_CELL_COMMITTED_CAPITAL_CKB','2391');
    const reserve=(index:number)=>reserveRoomPocket({
     resourceId:'reserve-'+index,delegateAddress:'reserved-delegate-'+index,privateKey:'0x'+'9'.repeat(64),
    },database,async()=>{});
    const results=await Promise.allSettled([reserve(1),reserve(2)]);
    expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1);
    expect(results.filter(result=>result.status==='rejected').map(result=>String(result.reason))).toEqual([
     expect.stringContaining('terminal-capacity budget'),
    ]);
    vi.stubEnv('TRYCOVE_QUOTA_CELL_TERMINAL_BUDGET_CKB','536');
    await expect(reserve(3)).rejects.toThrow('committed-capital budget');
    expect((await database.select().from(schema.managedQuotaCellWallets)).map(row=>row.resourceId).filter(id=>id.startsWith('reserve-'))).toHaveLength(1);
   }finally{if(oldDatabaseUrl===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=oldDatabaseUrl;}
  } finally {vi.unstubAllEnvs();await client.close();}
 },60000);
});
