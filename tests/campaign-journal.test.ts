import {randomBytes,randomUUID} from 'node:crypto';
import {readdir,readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {CellInput,ClientPublicTestnet,HasherCkb,OutPoint,Script,SignerCkbPrivateKey,Transaction,numLeToBytes} from '@ckb-ccc/core';
import {drizzle} from 'drizzle-orm/pglite';
import {eq,isNotNull} from 'drizzle-orm';
import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import * as schema from '../lib/schema';
import type {db} from '../lib/db';
import {CampaignSigningClosed,PudgeUnavailable,signApprovedCampaign,submitApprovedCampaign} from '../lib/trials/campaign-signing';
import {crowdCellCampaignDraft} from '../lib/trials/crowdcell-campaign-room';
import {crowdCellContracts,pudgeSecpDep} from '../lib/trials/crowdcell-campaign-policy';
import {createGuidedTrialStore} from '../lib/trials/guided-room-store';
import {choosePoolCells} from '../lib/trials/payout-chain';
import {advancePayout,PoolCellsBusy,type PayoutChain} from '../lib/trials/payout-journal';
import {maintainPool} from '../lib/trials/pool-maintenance';
import {recoverableWalletForSigning,reserveRecoverableWallet} from '../lib/trials/recoverable-wallet';
import {saveTrialDraft,setTrialPackState} from '../lib/trials/trial-packs';
import {readWalletSession} from '../lib/trials/wallet-session-store';

const fixture=vi.hoisted(()=>({database:null as unknown,inspect:vi.fn(),check:vi.fn()}));
vi.mock('../lib/db',()=>({get db(){return fixture.database;}}));
vi.mock('../lib/trials/pudge-chain',async original=>({...await original<object>(),inspectPudgeTransaction:fixture.inspect,checkPudge:fixture.check}));

const CKB=100_000_000n,tip=10_000n;
const draft=crowdCellCampaignDraft('available');
const poolId=randomUUID();
// The JSON-RPC answers CCC's own client sees.
const node={cell:null as unknown,send:vi.fn()};
const answers:Record<string,(params:unknown[])=>unknown>={get_tip_block_number:()=>'0x'+tip.toString(16),
  get_live_cell:()=>({status:'live',cell:node.cell}),estimate_cycles:()=>({cycles:'0x1'}),send_transaction:params=>node.send(params)};
let pg:PGlite,database:typeof db;

beforeAll(async()=>{
  pg=new PGlite();
  for(const name of (await readdir('migrations')).filter(name=>name.endsWith('.sql')).sort())await pg.exec(await readFile('migrations/'+name,'utf8'));
  database=drizzle(pg,{schema}) as unknown as typeof db;
  fixture.database=database;
  vi.stubEnv('TRYCOVE_MANAGED_WALLET_KEY','f'.repeat(64));
  vi.stubEnv('TRYCOVE_FUNDED_KHIE_PACKS',`${draft.id}|${poolId}|https://crowdcell.vercel.app|session|crowdcell-create|10`);
  await database.insert(schema.projects).values({id:draft.productId,name:'CrowdCell',description:'Fixture',sourceUrl:'',revision:'fixture',
    observedAt:new Date(),registryState:'published'});
  await saveTrialDraft(draft,database,undefined,{requestContext:'organizer'});
  await setTrialPackState(draft.id,1,'published',database);
  await database.insert(schema.pudgePools).values({id:poolId,packId:draft.id,packVersion:1,address:'pool',recoveryAddress:'owner',
    budgetCkb:49400,allocationCkb:494,hostedExpiresAt:new Date(Date.now()+3_600_000)});
  await database.insert(schema.trialWalletRecoveryHealth).values({poolId,checkedAt:new Date()});
},120_000);
afterAll(async()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();await pg.close();});
beforeEach(()=>{
  node.send.mockReset();
  vi.stubGlobal('fetch',async(_:unknown,init:{body:string})=>{
    const {id,method,params}=JSON.parse(init.body);
    if(!answers[method])throw new Error('Unexpected '+method);
    return Response.json({jsonrpc:'2.0',id,result:answers[method](params)});
  });
  fixture.inspect.mockReset().mockResolvedValue({status:'unknown',confirmations:0});
  fixture.check.mockReset().mockResolvedValue(undefined);
});

async function reserved() {
  const session=await createGuidedTrialStore(database).createSession(draft.id,true);
  expect(await reserveRecoverableWallet(session.sessionId,session.accessToken,database,
    {pudgeAddress:async(value:string)=>value,pudgeBalance:async()=>90_000n*CKB})).toBe(true);
  const [resource]=await database.select().from(schema.preparedResources).where(eq(schema.preparedResources.assignedSessionId,session.sessionId));
  return {sessionId:session.sessionId,resourceId:resource.id};
}

async function approvedCampaign() {
  const session=await reserved();
  await database.update(schema.pudgeAllocations).set({state:'paid',payoutTx:'0x'+randomBytes(32).toString('hex'),outputIndex:0}).where(eq(schema.pudgeAllocations.sessionId,session.sessionId));
  const wallet=(await recoverableWalletForSigning(session.resourceId))!;
  const owner=(await new SignerCkbPrivateKey(new ClientPublicTestnet(),wallet.privateKey).getRecommendedAddressObj()).script;
  const transaction=creation(owner);
  node.cell={output:{capacity:'0x'+(494n*CKB).toString(16),lock:{code_hash:owner.codeHash,hash_type:owner.hashType,args:owner.args},type:null},
    data:{content:'0x',hash:'0x'+'00'.repeat(32)}};
  await database.insert(schema.quotaCellApprovals).values({sessionId:session.sessionId,kind:'payment',state:'approved',
    unsignedTransaction:transaction.toHex(),hash:transaction.hash()});
  return {...session,transaction};
}

function creation(owner:Script) {
  const first=CellInput.from({previousOutput:{txHash:'0x'+'22'.repeat(32),index:0}});
  const head=Buffer.alloc(65);
  Buffer.from(owner.hash().slice(2),'hex').copy(head);
  head.writeBigUInt64LE(100n*CKB,32);
  head.writeBigUInt64LE(tip+500n,40);
  const text=(value:string)=>Buffer.concat([Buffer.from(numLeToBytes(value.length,2)),Buffer.from(value)]);
  const bytes=Buffer.concat([head,text('Fixture'),text('Test only'),Buffer.from([1])]);
  const capacity=BigInt(Math.ceil((170+bytes.length)*1.2))*CKB;
  const typeId=new HasherCkb();
  typeId.update(first.toBytes());
  typeId.update(numLeToBytes(0,8));
  return Transaction.from({inputs:[first],outputs:[
    {capacity,lock:{hashType:'data2',codeHash:crowdCellContracts.lock.codeHash,args:'0x'+head.subarray(40,48).toString('hex')},
      type:{hashType:'data2',codeHash:crowdCellContracts.campaign.codeHash,args:typeId.digest()+crowdCellContracts.pledgeLock.codeHash.slice(2)}},
    {capacity:494n*CKB-capacity-1000n,lock:owner}],outputsData:['0x'+bytes.toString('hex'),'0x'],
  cellDeps:[{depType:'code',outPoint:{txHash:crowdCellContracts.campaign.txHash,index:0}},{depType:'depGroup',outPoint:{txHash:pudgeSecpDep,index:0}}]});
}

it('retries a slow node without losing the approval, then replays one signature',async()=>{
  const campaign=await approvedCampaign();
  fixture.check.mockRejectedValueOnce(new Error('timeout'));
  await expect(signApprovedCampaign(campaign)).rejects.toBeInstanceOf(PudgeUnavailable);
  expect(await database.select().from(schema.temporaryWalletRequests).where(eq(schema.temporaryWalletRequests.sessionId,campaign.sessionId))).toEqual([]);
  const both=await Promise.all([signApprovedCampaign(campaign),signApprovedCampaign(campaign)]);
  const again=await signApprovedCampaign(campaign);
  expect(new Set([...both,again].map(result=>JSON.stringify(result.transaction))).size).toBe(1);
  expect(again.replayed).toBe(true);
  expect(Transaction.from(again.transaction).hash()).toBe(campaign.transaction.hash());
});

it('refuses anything other than the approved bytes while the wallet is open',async()=>{
  const campaign=await approvedCampaign();
  const changed=campaign.transaction.clone();
  changed.outputs[1].capacity-=1n;
  await expect(signApprovedCampaign({...campaign,transaction:changed})).rejects.toBeInstanceOf(CampaignSigningClosed);
  await database.update(schema.quotaCellApprovals).set({state:'rejected'}).where(eq(schema.quotaCellApprovals.sessionId,campaign.sessionId));
  await expect(signApprovedCampaign(campaign)).rejects.toBeInstanceOf(CampaignSigningClosed);
  await database.update(schema.quotaCellApprovals).set({state:'approved'}).where(eq(schema.quotaCellApprovals.sessionId,campaign.sessionId));
  await database.update(schema.preparedResources).set({expiresAt:new Date()}).where(eq(schema.preparedResources.id,campaign.resourceId));
  await expect(signApprovedCampaign(campaign)).rejects.toBeInstanceOf(CampaignSigningClosed);
});

it('sends an approved campaign once and accepts that the application got there first',async()=>{
  const campaign=await approvedCampaign();
  const {send}=node;
  send.mockImplementation(()=>{throw new Error('already in pool');});
  await expect(submitApprovedCampaign(campaign)).rejects.toBeInstanceOf(PudgeUnavailable);
  fixture.inspect.mockResolvedValueOnce({status:'unknown',confirmations:0}).mockResolvedValue({status:'pending',confirmations:0});
  await expect(submitApprovedCampaign(campaign)).resolves.toEqual({hash:campaign.transaction.hash(),state:'pending'});
  const sent=send.mock.calls.length;
  await expect(submitApprovedCampaign(campaign)).resolves.toMatchObject({state:'pending'});
  expect(send.mock.calls.length).toBe(sent);
  fixture.inspect.mockResolvedValue({status:'committed',confirmations:6});
  expect(await readWalletSession(campaign.sessionId,false)).toMatchObject({signed:true,open:true,receipt:{status:'verified',confirmations:6}});
  expect(await readWalletSession(randomUUID(),false)).toBeNull();
});

it('finishes a payout whose wallet already closed, so it cannot block the pool',async()=>{
  const first=await reserved();
  const payment=Transaction.from({outputs:[{capacity:494n*CKB,lock:Script.from({codeHash:'0x'+'11'.repeat(32),hashType:'type',args:'0x'})}],outputsData:['0x']});
  await database.update(schema.pudgeAllocations).set({signedPayout:payment.toHex()}).where(eq(schema.pudgeAllocations.sessionId,first.sessionId));
  await database.update(schema.preparedResources).set({expiresAt:new Date(Date.now()-1000)}).where(eq(schema.preparedResources.id,first.resourceId));
  const submit=vi.fn(async()=>payment.hash());
  const chain:PayoutChain={address:'pool',checkNetwork:async()=>{},balance:async()=>0n,prepare:async()=>payment,validate:async()=>{},
    inspect:async()=>({status:'unknown',confirmations:0}),submit,verify:async()=>{}};
  const config={poolId,expiresAt:new Date(Date.now()+60_000)};
  await expect(advancePayout(config,chain,database)).resolves.toMatchObject({state:'submitted'});
  await expect(advancePayout(config,{...chain,inspect:async()=>({status:'committed',confirmations:6})},database)).resolves.toMatchObject({state:'reconciled'});
  await expect(advancePayout({...config,expiresAt:new Date(0)},{...chain},database)).resolves.toMatchObject({state:'expired'});
  expect(submit).toHaveBeenCalledTimes(1);
});

it('does not vouch for admissions from a host that cannot fund wallets',async()=>{
  await database.delete(schema.trialWalletRecoveryHealth);
  vi.stubEnv('TRYCOVE_HOSTED_POOL_SIGNERS','');
  expect(await maintainPool('another-room')).toBeNull();
  expect(await maintainPool(draft.id,0)).toMatchObject({payout:'elsewhere',admissionsOpen:null});
  expect(await database.select().from(schema.trialWalletRecoveryHealth)).toEqual([]);
});

it('pays five testers at once from separate cells and holds the sixth until one frees up',async()=>{
  await database.update(schema.pudgeAllocations).set({state:'cancelled',signedPayout:null}).where(eq(schema.pudgeAllocations.state,'reserved'));
  await database.insert(schema.trialWalletRecoveryHealth).values({poolId,checkedAt:new Date()}).onConflictDoNothing();
  const sessions=await Promise.all(Array.from({length:6},()=>reserved()));
  const cells=Array.from({length:5},(_,index)=>OutPoint.from({txHash:'0x'+'33'.repeat(32),index}));
  const confirmed=new Set<string>(),sent=new Set<string>();
  const chain:PayoutChain={address:'pool',checkNetwork:async()=>{},balance:async()=>9_000n*CKB,validate:async()=>{},verify:async()=>{},
    prepare:async(target,held)=>{
      const free=cells.find(cell=>!held.some(other=>other.eq(cell)));
      if(!free)throw new PoolCellsBusy();
      return Transaction.from({inputs:[{previousOutput:free}],outputs:[{capacity:target.amount,
        lock:Script.from({codeHash:'0x'+'11'.repeat(32),hashType:'type',args:'0x'+randomBytes(20).toString('hex')})}],outputsData:['0x']});
    },
    inspect:async hash=>confirmed.has(hash)?{status:'committed',confirmations:6}:{status:sent.has(hash)?'pending':'unknown',confirmations:0},
    submit:async payment=>{sent.add(payment.hash());return payment.hash();}};
  const step=(sessionId:string)=>advancePayout({poolId,sessionId,expiresAt:new Date(Date.now()+60_000)},chain,database);
  const prepared=await Promise.all(sessions.map(session=>step(session.sessionId)));
  expect(prepared.map(result=>result.state).sort()).toEqual([...Array(5).fill('prepared'),'waiting']);
  const paid=sessions.filter((_,index)=>prepared[index].state==='prepared'),late=sessions[prepared.findIndex(result=>result.state==='waiting')];
  const rows=await database.select().from(schema.pudgeAllocations).where(isNotNull(schema.pudgeAllocations.signedPayout));
  expect(new Set(rows.map(row=>Transaction.fromBytes(row.signedPayout!).inputs[0].previousOutput.toHex())).size).toBe(5);
  for(const session of paid)expect((await step(session.sessionId)).state).toBe('submitted');
  expect(sent.size).toBe(5);
  // The newest payout can confirm first. Its tester does not wait behind the others.
  const newest=await step(paid[4].sessionId);
  confirmed.add(newest.hash!);
  expect((await step(paid[4].sessionId)).state).toBe('reconciled');
  expect((await step(paid[0].sessionId)).state).toBe('waiting');
  expect((await step(late.sessionId)).state).toBe('prepared');
  expect((await step(paid[4].sessionId)).state).toBe('idle');
});

it('picks one ready cell per payout and folds small change back in',()=>{
  const cell=(ckb:number)=>({capacity:BigInt(ckb)*CKB});
  const pick=(...sizes:number[])=>choosePoolCells(sizes.map(cell),494n*CKB)?.map(item=>Number(item.capacity/CKB))??null;
  expect(pick(5000,556,556)).toEqual([556]);
  expect(pick(5000,62,556,88)).toEqual([556,62,88]);
  expect(pick(62,62,62,62,62,62,556)).toHaveLength(5);
  expect(pick(494,62,88)).toEqual([494,88]);
  expect(pick(494,60)).toBeNull();
  expect(pick(...Array(20).fill(40))).toBeNull();
});
