import {createHash,createHmac,randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {resolve} from 'node:path';
import {Address,Transaction,type Hex,type Script} from '@ckb-ccc/core';
import {CKB_WORKBENCH_RECIPE,parseWorkbenchIntent,WORKBENCH_CAPACITY,WORKBENCH_FEE,
  type WorkbenchCell,type WorkbenchState} from '../../lib/trials/ckb-workbench';
import {DevnetSigner,localClient,readCommit,waitFor,type OutPoint} from './devnet';
import {generationDirectory,guardedDevnet,removeGeneration} from './workbench-process';
import {openWorkbenchStore} from './workbench-store';

type Chain = Awaited<ReturnType<typeof guardedDevnet>>;
type StoredLease = {
  state: WorkbenchState;
  expires: number;
  generation: string;
  transaction?: string;
  signed?: string;
  broadcasts?: number;
  cleanupPending?: boolean;
  simulatedAckLost?: boolean;
};
type Lease = StoredLease & {
  chain?: Chain;
  signer?: DevnetSigner;
  busy?: boolean;
};
const key=(secret:string,generation:string,role:string)=>
  ('0x'+createHmac('sha256',secret).update(JSON.stringify(['trycove/ckb-devnet/v1',generation,role])).digest('hex')) as Hex;

function send(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});
  response.end(JSON.stringify(value));
}
function point(txHash: string, index: string): OutPoint {
  return {tx_hash:txHash as Hex,index:index as Hex};
}

async function liveStatus(chain: Chain, outPoint: OutPoint) {
  return (await chain.rpc<{status:string}>('get_live_cell',[outPoint,true])).status;
}

async function attach(binary:string,root:string,secret:string,lease:Lease) {
  const sourceKey=key(secret,lease.generation,'source');
  const initializer=new DevnetSigner(localClient('http://127.0.0.1:1/'),sourceKey);
  const {script}=await initializer.getAddressObjSecp256k1();
  const chain=lease.chain=await guardedDevnet({binary,directory:generationDirectory(root,lease.generation),
    generation:lease.generation,sponsor:script,capacity:WORKBENCH_CAPACITY,expires:Math.max(lease.expires,Date.now()+5000)});
  if (lease.state.genesis && chain.genesis!==lease.state.genesis) throw new Error('Saved devnet genesis does not match the restarted node.');
  lease.signer=new DevnetSigner(chain.client,sourceKey);
  if (!lease.state.genesis) {
    if (await liveStatus(chain,chain.seed)!=='live') throw new Error('The prepared cell is not live.');
    const source=await lease.signer.getRecommendedAddress();
    const receiver=await new DevnetSigner(chain.client,key(secret,lease.generation,'receiver')).getRecommendedAddress();
    lease.state={phase:'ready',genesis:chain.genesis,source,receiver,cells:[{txHash:chain.seed.tx_hash,index:chain.seed.index,status:'live',
      lock:source,shannons:WORKBENCH_CAPACITY.toString(),data:'0x'}]};
  }
  return chain;
}

async function readIntent(request: IncomingMessage) {
  let bytes='';
  for await (const chunk of request) {
    bytes+=chunk.toString();
    if (bytes.length>256) throw new Error('The transaction options are too large.');
  }
  return parseWorkbenchIntent(JSON.parse(bytes));
}

async function draft(lease: Lease, request: IncomingMessage) {
  const intent=await readIntent(request);
  const {chain,signer}=lease;
  const {receiver}=lease.state;
  if (!chain||!signer||!receiver || lease.expires<=Date.now()) throw new Error('The workspace expired.');
  if (await liveStatus(chain,chain.seed)!=='live') throw new Error('The funding cell is no longer live.');
  const source=await signer.getRecommendedAddressObj();
  const target=intent.destination==='self' ? source : await Address.fromString(receiver,chain.client);
  const transaction=Transaction.from({
    inputs:[{previousOutput:{txHash:chain.seed.tx_hash,index:chain.seed.index}}],
    outputs:[{lock:target.script,capacity:BigInt(intent.shannons),type:null},
      {lock:source.script,capacity:WORKBENCH_CAPACITY-BigInt(intent.shannons)-WORKBENCH_FEE,type:null}],
    outputsData:['0x','0x'],
  });
  for (const output of transaction.outputs) (output as {type?: Script|null}).type=null;
  const related=await signer.getRelatedScripts(transaction);
  transaction.cellDeps=related.flatMap(item=>item.cellDeps.map(info=>info.cellDep));
  const hash=transaction.hash();
  lease.transaction=transaction.toHex();
  lease.state={...lease.state,draft:{hash,intent,fee:WORKBENCH_FEE.toString(),
    outputs:transaction.outputs.map((output,index)=>({txHash:hash,index:'0x'+index.toString(16),status:'planned',
      lock:index===0?target.toString():source.toString(),shannons:output.capacity.toString(),data:'0x'}))}};
}

async function execute(lease:Lease,persist:()=>void) {
  const {chain,signer}=lease;
  const input=lease.state.cells?.[0];
  const draft=lease.state.draft;
  if (!chain||!signer||!input||!draft||!lease.transaction) throw new Error('The transaction is unavailable.');
  const expired=lease.expires<=Date.now();
  if (expired&&!lease.signed) throw new Error('The workspace expired before signing.');
  const transaction=Transaction.fromBytes(lease.transaction);
  const signed=lease.signed?Transaction.fromBytes(lease.signed):await signer.signTransaction(transaction);
  const hash=signed.hash();
  if (signed.inputs.length!==transaction.inputs.length || signed.outputs.length!==transaction.outputs.length ||
      signed.inputs.some((input,index)=>input.previousOutput.txHash!==transaction.inputs[index].previousOutput.txHash ||
        input.previousOutput.index!==transaction.inputs[index].previousOutput.index) ||
      signed.outputs.some((output,index)=>!output.lock.eq(transaction.outputs[index].lock) ||
        output.capacity!==transaction.outputs[index].capacity || output.type!==transaction.outputs[index].type ||
        signed.outputsData[index]!==transaction.outputsData[index]))
    throw new Error('The signed transaction changed the reviewed inputs or outputs.');
  if (hash!==draft.hash) throw new Error('The signed transaction changed the reviewed hash.');
  if (!lease.signed) {lease.signed=signed.toHex();persist();}
  const existing=await chain.client.getTransactionNoCache(hash);
  if (!existing || existing.status==='unknown') {
    if (expired) throw new Error('The workspace expired before broadcast.');
    lease.broadcasts=(lease.broadcasts??0)+1;
    persist();
    if (await chain.client.sendTransaction(signed)!==hash) throw new Error('CKB returned a different transaction ID.');
    if (process.env.TRYCOVE_CKB_WORKBENCH_SIMULATE_ACK_LOSS==='1' && !lease.simulatedAckLost) {
      lease.simulatedAckLost=true;persist();
      throw new Error('Simulated lost broadcast acknowledgement after CKB accepted the transaction.');
    }
  }
  const committed=await waitFor('the reviewed transaction to commit',()=>readCommit(chain.rpc,hash),35_000);
  const inputStatus=await liveStatus(chain,chain.seed);
  const cells=await Promise.all(draft.outputs.map(async cell=>({...cell,status:await liveStatus(chain,point(cell.txHash,cell.index))})));
  if (await chain.rpc('get_block_hash',['0x0'])!==chain.genesis || inputStatus==='live' || cells.some(cell=>cell.status!=='live')) {
    throw new Error('The observed cells did not match the reviewed transaction.');
  }
  const consumed={...input,status:inputStatus};
  const body={recipe:CKB_WORKBENCH_RECIPE,network:'ckb_dev',genesis:chain.genesis,intent:draft.intent,
    feeShannons:draft.fee,input:consumed,outputs:cells,commit:committed};
  const sha256=createHash('sha256').update(JSON.stringify(body)).digest('hex');

  lease.state={...lease.state,phase:'committed',cells:[consumed,...cells],result:{hash,block:committed.blockHash,height:committed.height,sha256}};
  return JSON.stringify({...body,sha256},null,2);
}

export function createCkbWorkbench(binary:string,capacity:number,otherActive:()=>number,secret:string) {
  const root=resolve(process.env.TRYCOVE_CKB_WORKBENCH_STORAGE??'.data/ckb-workbench');
  const leaseMs=Number(process.env.TRYCOVE_CKB_WORKBENCH_LEASE_MS??1_200_000);
  if (!Number.isSafeInteger(leaseMs)||leaseMs<5000||leaseMs>1_200_000) throw new Error('Invalid workbench lease length.');
  mkdirSync(root,{recursive:true,mode:0o700});
  const store=openWorkbenchStore(root);
  const leases=new Map<string,Lease>(store.records().map(({owner,payload})=>[owner,JSON.parse(payload)]));
  const active=()=>[...leases.values()].filter(lease=>lease.busy||lease.chain||lease.cleanupPending||['preparing','resetting','ready','running','retry','review'].includes(lease.state.phase)).length;
  const maxActive=Math.min(capacity,4);
  if (active()>maxActive) {store.close();throw new Error('Configured capacity is below the number of retained workspaces.');}
  const available=()=>active()<maxActive&&active()+otherActive()<capacity;
  const keep=(owner:string,lease:Lease,body?:string)=>{
    const {chain:_chain,signer:_signer,busy:_busy,...persistent}=lease;
    store.save(owner,lease.generation,JSON.stringify(persistent),body);
  };
  async function discard(lease:Lease) {
    await lease.chain?.close();
    await removeGeneration(generationDirectory(root,lease.generation));
    lease.chain=undefined;
    lease.signer=undefined;
  }
  async function cleanup(owner:string,lease:Lease) {
    await discard(lease);
    lease.cleanupPending=false;
    keep(owner,lease);
  }
  async function connect(lease:Lease) {
    if (lease.chain) return;
    const chain=await attach(binary,root,secret,lease);
    void chain.ended.then(()=>{
      if (lease.chain===chain) {lease.chain=undefined;lease.signer=undefined;}
    });
  }
  function start(owner:string,lease:Lease,operation:()=>Promise<void>) {
    lease.busy=true;
    void operation().catch(error=>console.error('CKB workbench lifecycle:',error.message))
      .finally(()=>{lease.busy=false;});
  }
  async function provision(owner:string,lease:Lease) {
    try {await connect(lease);}
    catch(error) {
      console.error('CKB workbench preparation:',error);
      lease.state={...lease.state,phase:'failed'};
      lease.cleanupPending=true;
      keep(owner,lease);
      await cleanup(owner,lease);
      return;
    }
    keep(owner,lease);
  }
  async function run(owner:string,lease:Lease) {
    try {
      await connect(lease);
      const body=await execute(lease,()=>keep(owner,lease));
      lease.cleanupPending=true;
      keep(owner,lease,body);
    } catch(error) {
      console.error('CKB workbench execution:',error);
      lease.state={...lease.state,phase:'retry',result:undefined};
      lease.cleanupPending=false;
      keep(owner,lease);
      return;
    }
    await cleanup(owner,lease);
  }
  async function reset(owner:string,lease:Lease) {
    await discard(lease);
    const next={...lease,generation:randomUUID(),expires:Date.now()+leaseMs,state:{phase:'preparing' as const},
      transaction:undefined,signed:undefined,broadcasts:undefined,simulatedAckLost:undefined,cleanupPending:false};
    keep(owner,next);
    Object.assign(lease,next);
    await provision(owner,lease);
  }
  async function expire(owner:string,lease:Lease) {
    // Reconcile a possible submission before removing its chain.
    if (lease.signed&&['running','retry'].includes(lease.state.phase)) {
      await run(owner,lease);
      if (lease.state.phase==='committed') return;
      // A failed read cannot establish that an earlier broadcast had no effect.
      // Stop the processes while retaining the journal and chain for reconciliation.
      lease.state={...lease.state,phase:'review'};
      keep(owner,lease);
      await lease.chain?.close();
      return;
    }
    lease.state={...lease.state,phase:'expired'};
    lease.cleanupPending=true;
    keep(owner,lease);
    await cleanup(owner,lease);
  }

  for (const [owner,lease] of leases) {
    const phase=lease.state.phase;
    if (phase==='resetting') start(owner,lease,()=>reset(owner,lease));
    else if (lease.cleanupPending) start(owner,lease,()=>cleanup(owner,lease));
    else if (['committed','expired','failed','review'].includes(phase)) continue;
    else if (lease.expires<=Date.now()) start(owner,lease,()=>expire(owner,lease));
    else if (phase==='running') start(owner,lease,()=>run(owner,lease));
    else start(owner,lease,()=>provision(owner,lease));
  }
  const sweep=setInterval(()=>{
    for (const [owner,lease] of leases) {
      if (lease.busy) continue;
      if (lease.state.phase==='resetting') {start(owner,lease,()=>reset(owner,lease));continue;}
      if (lease.cleanupPending) {start(owner,lease,()=>cleanup(owner,lease));continue;}
      if (lease.expires>Date.now()||['committed','expired','failed','review'].includes(lease.state.phase)) continue;
      start(owner,lease,()=>expire(owner,lease));
    }
  },1000);
  sweep.unref();
  return {active,async handle(request:IncomingMessage,response:ServerResponse,owner:string) {
    if (!/^[a-f0-9]{64}$/.test(owner)) return send(response,404,{error:'Workbench unavailable.'});
    const lease=leases.get(owner);
    const url=new URL(request.url??'/','http://127.0.0.1');
    const action=url.pathname;
    if (request.method==='GET'&&action==='/workbench/state') return send(response,200,lease?.state??{phase:'idle'});
    if (request.method==='GET'&&action==='/workbench/history') return send(response,200,store.history(owner));
    if (request.method==='GET'&&action==='/workbench/receipt') {
      const generation=url.searchParams.get('generation')??lease?.generation;
      const receipt=generation&&store.receipt(owner,generation);
      if (!receipt) return send(response,404,{error:'No verified receipt yet.'});
      response.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      response.end(receipt);
      return;
    }
    if (request.method!=='POST') return send(response,405,{error:'Action unavailable.'});
    if (action==='/workbench/prepare') {
      if (lease) return send(response,200,lease.state);
      if (process.env.TRYCOVE_TRIAL_ADMISSIONS_PAUSED==='1') return send(response,503,{error:'New workspaces are paused.'});
      if (leases.size>=128||!available()) return send(response,429,{error:'All workspaces are in use.'});
      const next:Lease={state:{phase:'preparing'},expires:Date.now()+leaseMs,generation:randomUUID()};
      keep(owner,next);
      leases.set(owner,next);
      start(owner,next,()=>provision(owner,next));
      return send(response,202,next.state);
    }
    if (!lease||lease.busy) return send(response,409,{error:'A workspace operation is already in progress.'});
    if (action==='/workbench/reset'&&['committed','expired','failed'].includes(lease.state.phase)) {
      if (process.env.TRYCOVE_TRIAL_ADMISSIONS_PAUSED==='1') return send(response,503,{error:'New workspaces are paused.'});
      if (!available()||store.generations(owner)>=16) return send(response,429,{error:'Workspace capacity reached.'});
      lease.state={...lease.state,phase:'resetting'};
      keep(owner,lease);
      start(owner,lease,()=>reset(owner,lease));
      return send(response,202,lease.state);
    }
    if (lease.expires<=Date.now() && !(action==='/workbench/execute'&&lease.state.phase==='review'&&lease.signed)) {
      return send(response,409,{error:'This workspace expired.'});
    }
    if (action==='/workbench/draft'&&lease.state.phase==='ready') {
      lease.busy=true;
      try {await connect(lease);await draft(lease,request);keep(owner,lease);return send(response,200,lease.state);}
      catch(error) {return send(response,400,{error:error instanceof Error?error.message:'Invalid transaction options.'});}
      finally {lease.busy=false;}
    }
    if (action==='/workbench/execute'&&lease.transaction&&['ready','retry','review'].includes(lease.state.phase)) {
      if (url.searchParams.get('hash')!==lease.state.draft?.hash) return send(response,409,{error:'Review the current transaction before submitting.'});
      lease.state={...lease.state,phase:'running'};
      keep(owner,lease);
      start(owner,lease,()=>run(owner,lease));
      return send(response,202,lease.state);
    }
    return send(response,409,{error:'This action is unavailable for the current workspace.'});
  }};
}
