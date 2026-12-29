import {Address, ClientPublicTestnet} from '@ckb-ccc/core';
import {z} from 'zod';

export const SHANNONS = 100_000_000n;
const genesis = '0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606';
export const PUDGE_RPC_URL = 'https://testnet.ckbapp.dev/';
const client = new ClientPublicTestnet({url:PUDGE_RPC_URL});
export const txHash = z.string().toLowerCase().regex(/^0x[0-9a-f]{64}$/);
const quantity = z.string().regex(/^0x[0-9a-f]+$/).transform(BigInt);
const script = z.object({code_hash:txHash, hash_type:z.string(), args:z.string()});
const output = z.object({capacity:quantity,lock:script,type:script.nullable()});
const outpoint = z.object({tx_hash:txHash,index:quantity});
const transaction = z.object({
  tx_status:z.object({status:z.string(),block_number:quantity.nullable().optional()}),
  transaction:z.object({
    inputs:z.array(z.object({previous_output:outpoint})),
    outputs:z.array(output),outputs_data:z.array(z.string()),
  }).nullable(),
});

async function rpc(method:string, params:unknown[]) {
  const result = await fetch(PUDGE_RPC_URL, {
    method:'POST', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(9000),
    headers:{'Content-Type':'application/json'}, body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
  });
  if (!result.ok) throw new Error('Pudge RPC unavailable.');
  const body = await result.json();
  if (body.error) throw new Error('Pudge RPC unavailable.');
  return body.result as unknown;
}

export async function pudgeAddress(value:string) {
  if (!/^ckt1[0-9a-z]{20,250}$/.test(value)) throw new Error('Enter a Pudge address starting with ckt1.');
  const address = await Address.fromString(value, client);
  return address.toString();
}

async function lock(address:string) {
  const {script} = await Address.fromString(address,client);
  return {code_hash:script.codeHash,hash_type:script.hashType,args:script.args};
}
function sameLock(a:z.infer<typeof script>, b:z.infer<typeof script>) {
  return a.code_hash===b.code_hash && a.hash_type===b.hash_type && a.args===b.args;
}
export async function checkPudge() {
  if (await rpc('get_block_hash',['0x0']) !== genesis) throw new Error('Pudge identity could not be verified.');
}

export async function pudgeBalance(address:string) {
  await checkPudge();
  const search = {script:await lock(address),script_type:'lock',script_search_mode:'exact'};
  const page = z.object({objects:z.array(z.object({output,output_data:z.string()}))});
  const {objects} = page.parse(await rpc('get_cells',[search,'asc','0x64']));
  if (objects.length >= 100) throw new Error('Use a dedicated pool address with fewer than 100 live cells.');
  return objects.reduce((total, cell) => total + (cell.output.type===null && cell.output_data==='0x' ? cell.output.capacity : 0n), 0n);
}

/** The newest block number. */
export const pudgeTip=async()=>quantity.parse(await rpc('get_tip_block_number',[]));

export async function inspectPudgeTransaction(hash:string, expected?:{address:string;shannons:string}) {
  const [,value,height] = await Promise.all([checkPudge(),rpc('get_transaction',[txHash.parse(hash)]),rpc('get_tip_block_number',[])]);
  if (value === null) return {status:'unknown',confirmations:0};
  const {tx_status:receipt,transaction:tx} = transaction.parse(value);
  if (receipt.status!=='committed' || receipt.block_number==null) return {status:receipt.status,confirmations:0};
  // Asked at the same moment, the tip can trail a block that has just been found.
  const latest=quantity.parse(height), tip=latest<receipt.block_number?receipt.block_number:latest;
  const destination=expected?await lock(expected.address):null;
  const expectedAction=expected&&destination&&tx
    ? tx.outputs.some((cell,index)=>cell.type===null && tx.outputs_data[index]==='0x' &&
      cell.capacity===BigInt(expected.shannons) && sameLock(cell.lock,destination)) ? 'matched' : 'mismatch'
    : 'unchecked';
  return {status:receipt.status,confirmations:Number(tip-receipt.block_number+1n),expectedAction};
}

export async function readVerifiedPudgeTransfer(input:{hash:string; index:number; from:string; to:string; after:Date; amount?:bigint; maxFee?:bigint}) {
  await checkPudge();
  const [from,to,tip,receipt] = await Promise.all([
    lock(input.from),lock(input.to),rpc('get_tip_block_number',[]).then(value=>quantity.parse(value)),
    rpc('get_transaction',[txHash.parse(input.hash)]).then(value=>transaction.parse(value)),
  ]);
  const tx = receipt.transaction;
  const height = receipt.tx_status.block_number;
  if (!tx || receipt.tx_status.status!=='committed' || height==null || tip-height<5n || !tx.inputs.length || tx.inputs.length>12) {
    throw new Error('Transfer needs six confirmations and at most twelve inputs.');
  }
  const block = z.object({timestamp:quantity}).parse(await rpc('get_header_by_number',['0x'+height.toString(16)]));
  if (block.timestamp < BigInt(input.after.getTime())) throw new Error('The transfer predates the funding operation.');
  const target = tx.outputs[input.index];
  if (!target || target.type!==null || tx.outputs_data[input.index]!=='0x' || !sameLock(target.lock,to) ||
    (input.amount!==undefined && target.capacity!==input.amount)) throw new Error('Pudge output does not match the reservation.');
  const previous = await Promise.all(tx.inputs.map(async ({previous_output}) => {
    const prior = transaction.parse(await rpc('get_transaction',[previous_output.tx_hash])).transaction;
    const index = Number(previous_output.index);
    return {cell:prior?.outputs[index],data:prior?.outputs_data[index]};
  }));
  if (!previous.every(({cell,data})=>cell && cell.type===null && data==='0x' && sameLock(cell.lock,from))) {
    throw new Error('Use only ordinary CKB cells from the dedicated pool address.');
  }
  if (input.amount===undefined && (tx.outputs.length!==1 || input.index!==0)) {
    throw new Error('Recovery requires a single sweep output to the saved recovery address.');
  }
  const fee = previous.reduce((total, item) => total + item.cell!.capacity, 0n) - tx.outputs.reduce((total, cell) => total + cell.capacity, 0n);
  if (input.maxFee !== undefined && (fee <= 0n || fee > input.maxFee)) throw new Error('The return fee exceeds the pool policy.');
  return {capacity: target.capacity, fee};
}

export async function verifyPudgeTransfer(input:Parameters<typeof readVerifiedPudgeTransfer>[0]) {
  await readVerifiedPudgeTransfer(input);
}
