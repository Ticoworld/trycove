import {Address, ClientPublicTestnet} from '@ckb-ccc/core';
import {afterEach, expect, it, vi} from 'vitest';
import {inspectPudgeTransaction, pudgeAddress, pudgeBalance, SHANNONS, verifyPudgeTransfer} from '../lib/trials/pudge-chain';

const client = new ClientPublicTestnet();
const codeHash = '0x'+'ab'.repeat(32);
const lock = (byte:string)=>({code_hash:codeHash,hash_type:'type',args:'0x'+byte.repeat(20)});
const address = (byte:string)=>Address.fromScript({codeHash,hashType:'type',args:lock(byte).args},client).toString();
const genesis = '0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606';
const hash = '0x'+'f0'.repeat(32);
const prior = '0x'+'f1'.repeat(32);
const hex = (value:bigint)=>'0x'+value.toString(16);
const cell = (byte:string, capacity:bigint, type=null)=>({lock:lock(byte),capacity:hex(capacity),type});

afterEach(()=>vi.unstubAllGlobals());

function rpc(withInput='01', depth=5, chain=genesis) {
  vi.stubGlobal('fetch',vi.fn(async (_url,init:RequestInit)=>{
    const {method,params}=JSON.parse(String(init.body));
    const results:Record<string,unknown>={
      get_block_hash:chain, get_tip_block_number:hex(BigInt(10+depth)),
      get_header_by_number:{timestamp:hex(5000n)},
      get_cells:{objects:[{output:cell('01',100n*SHANNONS),output_data:'0x'},
        {output:cell('01',90n*SHANNONS),output_data:'0x01'}]},
      get_transaction:params[0]===prior
        ? {tx_status:{status:'committed'},transaction:{inputs:[],outputs:[cell(withInput,160n*SHANNONS)],outputs_data:['0x']}}
        : {tx_status:{status:'committed',block_number:'0xa'},transaction:{
          inputs:[{previous_output:{tx_hash:prior,index:'0x0'}}],
          outputs:[cell('02',61n*SHANNONS)],outputs_data:['0x'],
        }},
    };
    return Response.json({result:results[method]});
  }));
}

it('uses canonical Pudge addresses and counts ordinary live capacity',async()=>{
  rpc();
  expect(await pudgeAddress(address('01'))).toBe(address('01'));
  await expect(pudgeAddress('ckb1invalid')).rejects.toThrow('Pudge');
  expect(await pudgeBalance(address('01'))).toBe(100n*SHANNONS);
  rpc('01',5,'wrong');
  await expect(pudgeBalance(address('01'))).rejects.toThrow('identity');
});

it('requires confirmation, dedicated inputs and the reserved amount before accepting proof',async()=>{
  const proof={hash,index:0,from:address('01'),to:address('02'),after:new Date(1000),amount:61n*SHANNONS};
  rpc();
  expect(await inspectPudgeTransaction(hash)).toMatchObject({status:'committed',confirmations:6,expectedAction:'unchecked'});
  expect(await inspectPudgeTransaction(hash,{address:address('02'),shannons:String(61n*SHANNONS)})).toMatchObject({expectedAction:'matched'});
  expect(await inspectPudgeTransaction(hash,{address:address('03'),shannons:String(61n*SHANNONS)})).toMatchObject({expectedAction:'mismatch'});
  await expect(verifyPudgeTransfer(proof)).resolves.toBeUndefined();
  await expect(verifyPudgeTransfer({...proof,after:new Date(6000)})).rejects.toThrow('predates');
  await expect(verifyPudgeTransfer({...proof,amount:62n*SHANNONS})).rejects.toThrow('output');
  rpc('03');
  await expect(verifyPudgeTransfer(proof)).rejects.toThrow('dedicated pool');
  rpc('01',4);
  await expect(verifyPudgeTransfer(proof)).rejects.toThrow('six confirmations');
});
