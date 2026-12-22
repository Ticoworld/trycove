import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Address,Transaction,type Hex,type Script} from '@ckb-ccc/core';
import {CKB_WORKBENCH_RECIPE,parseWorkbenchIntent,WORKBENCH_CAPACITY,WORKBENCH_FEE,
  type WorkbenchCell,type WorkbenchState} from '../../lib/trials/ckb-workbench';
import {DevnetSigner,localClient,readCommit,startDevnet,waitFor,type OutPoint} from './devnet';

type Chain = Awaited<ReturnType<typeof startDevnet>>;
type Lease = {
  state: WorkbenchState;
  expires: number;
  chain?: Chain;
  directory?: string;
  signer?: DevnetSigner;
  receiver?: string;
  input?: WorkbenchCell;
  transaction?: Transaction;
  signed?: Transaction;
  simulatedAckLost?: boolean;
  receipt?: string;
  history?: string[];
  drafting?: boolean;
};
const lifetime = 20 * 60_000;
const key = () => ('0x' + randomBytes(32).toString('hex')) as Hex;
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

async function dispose(lease: Lease) {
  const {chain,directory} = lease;
  lease.chain=undefined;
  lease.directory=undefined;
  lease.signer=undefined;
  lease.transaction=undefined;
  lease.signed=undefined;
  try {await chain?.close();}
  finally {if (directory) await rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:300});}
}

async function prepare(binary: string, lease: Lease) {
  const sourceKey = key();
  const initializer = new DevnetSigner(localClient('http://127.0.0.1:1/'),sourceKey);
  const {script} = await initializer.getAddressObjSecp256k1();
  lease.directory = await mkdtemp(join(tmpdir(),'trycove-ckb-workbench-'));
  const chain = lease.chain = await startDevnet(binary,lease.directory,randomUUID(),script,WORKBENCH_CAPACITY);
  if (await liveStatus(chain,chain.seed) !== 'live') throw new Error('The prepared cell is not live.');
  const signer = lease.signer = new DevnetSigner(chain.client,sourceKey);
  const source = await signer.getRecommendedAddress();
  const receiver = lease.receiver = await new DevnetSigner(chain.client,key()).getRecommendedAddress();
  const input:WorkbenchCell = lease.input = {txHash:chain.seed.tx_hash,index:chain.seed.index,status:'live',
    lock:source,shannons:WORKBENCH_CAPACITY.toString(),data:'0x'};
  lease.state = {phase:'ready',genesis:chain.genesis,source,receiver,cells:[input]};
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
  const {chain,signer,receiver,input}=lease;
  if (!chain||!signer||!receiver||!input || lease.expires<=Date.now()) throw new Error('The workspace expired.');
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
  lease.transaction=transaction;
  lease.state={...lease.state,draft:{hash,intent,fee:WORKBENCH_FEE.toString(),
    outputs:transaction.outputs.map((output,index)=>({txHash:hash,index:'0x'+index.toString(16),status:'planned',
      lock:index===0?target.toString():source.toString(),shannons:output.capacity.toString(),data:'0x'}))}};
}

async function execute(lease: Lease, transaction: Transaction) {
  const {chain,signer,input}=lease;
  const draft=lease.state.draft;
  if (!chain||!signer||!input||!draft) throw new Error('The transaction is unavailable.');
  if (lease.expires<=Date.now()) throw new Error('The workspace expired.');
  const signed=lease.signed??=await signer.signTransaction(transaction);
  const hash=signed.hash();
  if (signed.inputs.length!==transaction.inputs.length || signed.outputs.length!==transaction.outputs.length ||
      signed.inputs.some((input,index)=>input.previousOutput.txHash!==transaction.inputs[index].previousOutput.txHash ||
        input.previousOutput.index!==transaction.inputs[index].previousOutput.index) ||
      signed.outputs.some((output,index)=>!output.lock.eq(transaction.outputs[index].lock) ||
        output.capacity!==transaction.outputs[index].capacity || output.type!==transaction.outputs[index].type ||
        signed.outputsData[index]!==transaction.outputsData[index]))
    throw new Error('The signed transaction changed the reviewed inputs or outputs.');
  const existing=await chain.client.getTransaction(hash);
  if (!existing || existing.status==='unknown') {
    if (await chain.client.sendTransaction(signed)!==hash) throw new Error('CKB returned a different transaction ID.');
    if (process.env.TRYCOVE_CKB_WORKBENCH_SIMULATE_ACK_LOSS==='1' && !lease.simulatedAckLost) {
      lease.simulatedAckLost=true;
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
  lease.receipt=JSON.stringify({...body,sha256},null,2);
  lease.state={...lease.state,phase:'committed',cells:[consumed,...cells],result:{hash,block:committed.blockHash,height:committed.height,sha256}};
}

export function createCkbWorkbench(binary: string, capacity: number, otherActive: () => number) {
  const leases=new Map<string,Lease>();
  const active=()=>[...leases.values()].filter(lease=>lease.state.phase==='preparing'||lease.chain||lease.directory).length;
  const sweep=setInterval(()=>{
    for (const [owner,lease] of leases) {
      if (lease.expires>Date.now()||lease.drafting||['preparing','running'].includes(lease.state.phase)) continue;
      if (lease.chain) {
        lease.state={...lease.state,phase:'expired'};
        void dispose(lease).catch(console.error);
      }
      if (lease.expires+lifetime<=Date.now()) leases.delete(owner);
    }
  },3_000);
  sweep.unref();
  return {active,async handle(request:IncomingMessage,response:ServerResponse,owner:string) {
    if (!/^[a-f0-9]{64}$/.test(owner)) return send(response,404,{error:'Workbench unavailable.'});
    const lease=leases.get(owner);
    if (request.method==='GET'&&request.url==='/workbench/state') return send(response,200,lease?.state??{phase:'idle'});
    if (request.method==='GET'&&request.url==='/workbench/receipt') {
      if (!lease?.receipt) return send(response,404,{error:'No verified receipt yet.'});
      response.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      response.end(lease.receipt);
      return;
    }
    if (request.method==='GET'&&request.url==='/workbench/history') {
      response.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      response.end(JSON.stringify(lease?.history??[]));
      return;
    }
    if (request.method!=='POST') return send(response,405,{error:'Action unavailable.'});
    if (request.url==='/workbench/prepare') {
      if (lease) return send(response,200,lease.state);
      if (leases.size>=128||active()+otherActive()>=capacity) return send(response,429,{error:'All workspaces are in use.'});
      const next:Lease={state:{phase:'preparing'},expires:Date.now()+lifetime};
      leases.set(owner,next);
      void prepare(binary,next).catch(async error=>{
        console.error('CKB workbench preparation:',error.message);
        next.state={phase:'failed'};
        await dispose(next);
      }).catch(console.error);
      return send(response,202,next.state);
    }
    if (request.url==='/workbench/reset'&&lease&&['committed','expired','failed'].includes(lease.state.phase)) {
      if (lease.receipt) lease.history=[...(lease.history??[]),lease.receipt];
      lease.receipt=undefined;
      lease.transaction=undefined;
      lease.signed=undefined;
      lease.expires=Date.now()+lifetime;
      lease.state={phase:'preparing'};
      void prepare(binary,lease).catch(async error=>{
        console.error('CKB workbench reset:',error.message);
        lease.state={phase:'failed'};
        await dispose(lease);
      });
      return send(response,202,lease.state);
    }
    if (!lease||lease.expires<=Date.now()) return send(response,409,{error:'This workspace is unavailable or expired.'});
    if (request.url==='/workbench/draft'&&lease.state.phase==='ready'&&!lease.drafting) {
      lease.drafting=true;
      try {await draft(lease,request); return send(response,200,lease.state);}
      catch (error) {return send(response,400,{error:error instanceof Error?error.message:'Invalid transaction options.'});}
      finally {lease.drafting=false;}
    }
    const executionUrl = new URL(request.url??'/','http://127.0.0.1');
    if (executionUrl.pathname==='/workbench/execute'&&lease.transaction&&!lease.drafting&&['ready','retry'].includes(lease.state.phase)) {
      if (executionUrl.searchParams.get('hash')!==lease.state.draft?.hash) return send(response,409,{error:'Review the current transaction before submitting.'});
      lease.state={...lease.state,phase:'running'};
      void execute(lease,lease.transaction).then(()=>dispose(lease)).catch(error=>{
        console.error('CKB workbench execution:',error.message);
        if (lease.state.phase==='running') lease.state={...lease.state,phase:'retry',error:error instanceof Error?error.message:'unknown'} as WorkbenchState;
      });
      return send(response,202,lease.state);
    }
    return send(response,409,{error:'This action is unavailable for the current workspace.'});
  }};
}
