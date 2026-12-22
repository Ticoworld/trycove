import {randomBytes} from 'node:crypto';
import {SignerCkbPrivateKey,SignerJsonRpcErrorCode,Transaction} from '@ckb-ccc/core';
import {expect,test} from 'vitest';
import {client,withTrycoveKhie} from '../experiments/khie-repro/qualification-khie';

test('a lost Khie signing response is recovered under the original request ID', async () => {
  const transaction=Transaction.from({outputs:[],outputsData:[]});
  let approvals=0;
  let signatures=0;
  const signer=new class extends SignerCkbPrivateKey {
    override async signOnlyTransaction() {
      signatures++;
      return transaction;
    }
  }(client,'0x'+randomBytes(32).toString('hex'));
  const responses:Array<[string,number|undefined]>=[];
  let dropped=false;

  await withTrycoveKhie(signer,async request=>{
    approvals++;
    return request.toHex()===transaction.toHex();
  },async connector=>{
    expect((await connector.signOnlyTransaction(transaction)).toHex()).toBe(transaction.toHex());
  },undefined,{
    onResponse(method,response) {
      if(method==='sign_transaction'&&!dropped) {
        if(response.error) throw new Error('The initial request must execute before dropping its response.');
        dropped=true;
        throw new Error('Simulated loss of the first signing response');
      }
      responses.push([method,response.error?.code]);
    },
  });

  expect(dropped).toBe(true);
  expect(responses).toContainEqual(['sign_transaction',SignerJsonRpcErrorCode.DuplicateRequestId]);
  expect(responses).toContainEqual(['get_result',undefined]);
  expect(approvals).toBe(1);
  expect(signatures).toBe(1);
},35_000);
