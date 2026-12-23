import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {cp,mkdtemp,readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';

const binary=process.argv[2];
if (!binary||!isAbsolute(binary)) throw new Error('Pass the absolute path to CKB 0.210.0.');
assert.match(execFileSync(binary,['--version'],{encoding:'utf8',timeout:5000}),/^ckb 0\.210\.0\b/);
let root=await mkdtemp(join(tmpdir(),'trycove-ckb-phase5-'));
const restoreBackup=process.argv.includes('--restore-backup');
const bootstrap=createServer();
await new Promise(resolve=>bootstrap.listen(0,'127.0.0.1',resolve));
const {port}=bootstrap.address();
await new Promise(resolve=>bootstrap.close(resolve));
const origin='http://127.0.0.1:'+port;
const env={...process.env,TRYCOVE_SCENARIO_WORKER_URL:origin,
  TRYCOVE_SCENARIO_WORKER_SECRET:randomBytes(32).toString('hex'),TRYCOVE_SCENARIO_WORKSPACES:'2',
  TRYCOVE_CKB_WORKBENCH_STORAGE:root,TRYCOVE_CKB_WORKBENCH_LEASE_MS:restoreBackup?'55000':'25000',
  TRYCOVE_TRIAL_ADMISSIONS_PAUSED:'',
  TRYCOVE_CKB_WORKBENCH_SIMULATE_ACK_LOSS:'1',DATABASE_URL:'',TRYCOVE_MIGRATION_DATABASE_URL:''};
const [a,b,c]=Array.from({length:3},()=>randomBytes(32).toString('hex'));
const wait=async (name,check)=>{
  for(let i=0;i<(restoreBackup?350:160);i++) {
    const value=await check();
    if(value)return value;
    await delay(200);
  }
  throw new Error('Timed out: '+name);
};
const request=async (owner,action='state',body,method=action==='state'||action==='receipt'||action==='history'?'GET':'POST')=>{
  const response=await fetch(origin+'/workbench/'+action,{method,signal:AbortSignal.timeout(10000),
    headers:{authorization:'Bearer '+env.TRYCOVE_SCENARIO_WORKER_SECRET,'x-scenario-owner':owner},
    ...(body?{body:JSON.stringify(body)}:{})});
  return {status:response.status,body:await response.json()};
};
const state=async owner=>(await request(owner)).body;
const snapshot=(owner,generation)=>{
  const db=new DatabaseSync(join(root,'workbench.sqlite'),{readOnly:true});
  try{return JSON.parse((generation?db.prepare('SELECT payload FROM generation_journals WHERE owner=? AND generation=?').get(owner,generation):
    db.prepare('SELECT payload FROM leases WHERE owner=?').get(owner)).payload);}
  finally{db.close();}
};
const rpcPort=async generation=>{
  const text=await readFile(join(root,generation,'ckb.toml'),'utf8');
  return Number(text.match(/^listen_address = "127\.0\.0\.1:(\d+)"$/m)[1]);
};
const rpc=async (port,method,params=[])=>{
  const result=await fetch('http://127.0.0.1:'+port,{method:'POST',signal:AbortSignal.timeout(1500),
    headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  const body=await result.json();assert(!body.error,method);return body.result;
};
let worker;
async function boot() {
  worker=spawn(process.execPath,['--import','tsx','scripts/serve-private-scenario.ts',binary],{
    env,stdio:['ignore','inherit','inherit'],windowsHide:true,
  });
  await wait('worker listening',()=>state(a).then(()=>true,()=>false));
}
async function cut() {
  const child=worker;
  worker=undefined;
  if(!child||child.exitCode!==null||child.signalCode!==null)return;
  const exit=new Promise(resolve=>child.once('exit',resolve));
  child.kill('SIGKILL');
  await exit;
}
function verifyReceipt(receipt,hash) {
  const {sha256,...body}=receipt;
  assert.equal(sha256,createHash('sha256').update(JSON.stringify(body)).digest('hex'));
  assert.equal(body.commit.transaction.hash,hash);
  assert.deepEqual(body.outputs.map(({shannons,status})=>[shannons,status]),[['6100000000','live'],['6199990000','live']]);
  return sha256;
}
const missing=directory=>stat(directory).then(()=>false,error=>error.code==='ENOENT');
const pids=async generation=>JSON.parse(await readFile(join(root,generation,'processes.json'),'utf8'));
const stopped=pid=>{
  try {process.kill(pid,0);return false;}
  catch(error) {if (error.code==='ESRCH') return true;throw error;}
};
try {
  await boot();
  const duplicate=spawn(process.execPath,['--import','tsx','scripts/serve-private-scenario.ts',binary],{
    env,stdio:['ignore','ignore','pipe'],windowsHide:true,
  });
  let lockError='';
  duplicate.stderr.on('data',chunk=>{lockError+=chunk;});
  const duplicateExit=await new Promise(resolve=>duplicate.once('exit',resolve));
  assert.notEqual(duplicateExit,0);
  assert.match(lockError,/database is locked/i);
  const prepared=await Promise.all([request(a,'prepare'),request(b,'prepare')]);
  assert.deepEqual(prepared.map(response=>response.status),[202,202]);
  assert.equal((await request(c,'prepare')).status,429);
  const [first,second]=await Promise.all([a,b].map(owner=>wait('private chain',async()=>{
    const value=await state(owner);return value.phase==='ready'&&value;
  })));
  assert.notEqual(first.genesis,second.genesis);
  assert.notEqual(first.source,second.source);
  const old=snapshot(a);
  const oldPort=await rpcPort(old.generation);
  const otherPort=await rpcPort(snapshot(b).generation);
  const nativeProcesses=[...await pids(old.generation),...await pids(snapshot(b).generation)];
  assert.equal(new Set(nativeProcesses).size,4);
  assert(nativeProcesses.every(pid=>!stopped(pid)));
  assert.equal(await rpc(oldPort,'get_block_hash',['0x0']),first.genesis);
  assert.equal(await rpc(otherPort,'get_block_hash',['0x0']),second.genesis);
  const {body:draft}=await request(a,'draft',{amount:'61',destination:'receiver'});
  const hash=draft.draft.hash;
  const results=await Promise.all([request(a,'execute?hash='+hash),request(a,'execute?hash='+hash)]);
  assert.deepEqual(results.map(result=>result.status).sort(),[202,409]);
  await wait('lost acknowledgement',async()=>(await state(a)).phase==='retry');
  const signed=snapshot(a);
  assert.equal(signed.broadcasts,1);
  assert(signed.signed);
  const transaction=await wait('independent node commit',async()=>{
    const value=await rpc(oldPort,'get_transaction',[hash]);
    return value?.tx_status.status==='committed'&&value;
  });
  const block=await rpc(oldPort,'get_block',[transaction.tx_status.block_hash]);
  assert.equal(await rpc(oldPort,'get_block_hash',[block.header.number]),block.header.hash);
  assert(block.transactions.some(tx=>tx.hash===hash));
  await cut();
  await wait('interrupted worker descendants stopped',async()=>nativeProcesses.every(stopped)&&!(await rpc(oldPort,'get_tip_block_number').then(()=>true,()=>false))&&
    !(await rpc(otherPort,'get_tip_block_number').then(()=>true,()=>false)));
  if (restoreBackup) {
    const backup=await mkdtemp(join(tmpdir(),'trycove-workbench-backup-'));
    await cp(root,backup,{recursive:true});
    root=await mkdtemp(join(tmpdir(),'trycove-workbench-restored-'));
    await cp(backup,root,{recursive:true});
    env.TRYCOVE_CKB_WORKBENCH_STORAGE=root;
    env.TRYCOVE_TRIAL_ADMISSIONS_PAUSED='1';
    assert.equal(snapshot(a).signed,signed.signed);
    assert.equal(snapshot(a).broadcasts,1);
  }
  await boot();
  if (restoreBackup) assert.equal((await request(c,'prepare')).status,503);
  const result=await wait('same draft can reconcile',async()=>{
    const reply=await request(a,'execute?hash='+hash);
    return reply.status===202&&reply;
  });
  assert.equal(result.body.draft.hash,hash);
  await wait('durable commit',async()=>(await state(a)).phase==='committed');
  assert.equal(snapshot(a).broadcasts,1);
  const receipt=(await request(a,'receipt')).body;
  const sha256=verifyReceipt(receipt,hash);
  await wait('committed chain files removed',()=>missing(join(root,old.generation)));
  assert.equal((await request(b,'receipt')).status,404);
  if (restoreBackup) {
    assert.equal((await request(a,'reset')).status,503);
    await cut();
    env.TRYCOVE_TRIAL_ADMISSIONS_PAUSED='';
    await boot();
  }
  const resets=await wait('reset after cleanup',async()=>{
    const results=await Promise.all([request(a,'reset'),request(a,'reset')]);
    return results.some(result=>result.status===202)&&results;
  });
  assert.deepEqual(resets.map(result=>result.status).sort(),[202,409]);
  const next=await wait('replaced generation',async()=>{
    const value=await state(a);return value.phase==='ready'&&value;
  });
  assert.notEqual(next.genesis,first.genesis);
  const nextGeneration=snapshot(a).generation;
  assert.notEqual(nextGeneration,old.generation);
  const newPort=await rpcPort(nextGeneration);
  if (newPort!==oldPort) assert.equal(await rpc(oldPort,'get_tip_block_number').then(()=>true,()=>false),false);
  assert.equal(await rpc(newPort,'get_block_hash',['0x0']),next.genesis);
  assert.equal((await rpc(newPort,'get_transaction',[hash]))?.tx_status?.status??'unknown','unknown');
  await cut();
  await boot();
  const after=(await request(a,'history')).body;
  assert.equal(after.length,1);
  assert.equal(verifyReceipt(JSON.parse(after[0]),hash),sha256);
  assert.equal(snapshot(a,old.generation).signed,signed.signed);
  assert.equal(snapshot(a,old.generation).broadcasts,1);
  assert.deepEqual((await request(b,'history')).body,[]);
  const expiry=await wait('expiry and cleanup',async()=>{
    const [one,two]=await Promise.all([state(a),state(b)]);
    return one.phase==='expired'&&two.phase==='expired'&&await missing(join(root,nextGeneration))&&await missing(join(root,snapshot(b).generation));
  });
  assert(expiry);
  assert.equal((await request(a,'execute?hash='+hash)).status,409);
  assert.equal((await readdir(root,{withFileTypes:true})).filter(entry=>entry.isDirectory()).length,0);
  const evidence={genesis:first.genesis,concurrentGenesis:second.genesis,resetGenesis:next.genesis,hash,sha256,block:block.header.hash,
    submissionAttempts:1,workerRestarts:restoreBackup?3:2,restoredFromBackup:restoreBackup,nativeProcessesReaped:4,singleWorkerLock:true,overCapacityStatus:429,overlappingResetStatus:409,expiredAndCleaned:true,receipt};
  await writeFile(join(root,'qualification.json'),JSON.stringify(evidence,null,2));
  console.log(JSON.stringify({...evidence,receipt:undefined,artifact:join(root,'qualification.json')}));
} finally {
  await cut();
}
