import {describe,expect,it,vi} from 'vitest';
import {Cell,ClientPublicTestnet,Script,Transaction} from '@ckb-ccc/core';
import {verifyQuotaCellPayment} from '../lib/trials/quotacell-wallet-grant';

const data = (byte:string,count:number) => '0x'+byte.repeat(count);
const source = Script.from({codeHash:data('11',32),hashType:'type',args:data('11',20)});
const recipient = Script.from({...source,args:data('22',20)});
const policy = Script.from({codeHash:'0xd03e5921d5499f74ee734d48e51915a0b996840de1bcfc6a6703007ad810714e',hashType:'data2',args:data('33',32)});
const policyLock = Script.from({codeHash:'0x3b521cc4b552f109d092d8cc468a8048acb53c5952dbe769d2b2f9cf6e47f7f1',hashType:'data1',args:'0x'});
const fund = Script.from({codeHash:'0x5123908965c711b0ffd8aec642f1ede329649bda1ebdca6bd24124d3796f768a',hashType:'data1',args:policy.hash()});
const grant = {pocket:policy.hash(),recipient:recipient.args};
const amount = 6_100_000_000n;
const fee = 100_000n;

function fixture() {
  const policyOutput = {capacity:60_000_000_000n,lock:policyLock,type:policy};
  const inputs = [policyOutput,{capacity:20_000_000_000n,lock:source},{capacity:13_400_000_000n,lock:fund}];
  const cells = inputs.map((cellOutput,index) => Cell.from({
    outPoint:{txHash:data('44',32),index},cellOutput,outputData:'0x',
  }));
  const transaction = Transaction.from({
    inputs:cells.map(cell => ({previousOutput:cell.outPoint})),
    outputs:[policyOutput,{capacity:7_300_000_000n,lock:fund},{capacity:amount,lock:recipient},
      {capacity:20_000_000_000n-fee,lock:source}],
    outputsData:['0x','0x','0x','0x'],witnesses:['0x','0x','0x'],
  });
  transaction.setWitnessArgs(1,{lock:data('00',65),inputType:'0x5143413101000000'});
  const client = new ClientPublicTestnet();
  vi.spyOn(client,'getCellLive').mockImplementation(async point => cells[Number(point.index)]);
  return {client,transaction};
}

describe('resource-scoped QuotaCell wallet grant',() => {
  it('accepts the bounded delegate shape for the configured Pocket and recipient',async () => {
    const {client,transaction} = fixture();
    await expect(verifyQuotaCellPayment(client,transaction,source,grant,amount,fee)).resolves.toBeUndefined();
  });

  it('rejects any other Pocket, redirected payout and excess fee',async () => {
    const {client,transaction} = fixture();
    await expect(verifyQuotaCellPayment(client,transaction,source,{...grant,pocket:data('99',32)},amount,fee)).rejects.toThrow('assigned QuotaCell');
    transaction.outputs[2].lock = source;
    await expect(verifyQuotaCellPayment(client,transaction,source,grant,amount,fee)).rejects.toThrow('assigned QuotaCell');
    transaction.outputs[2].lock = recipient;
    transaction.outputs[3].capacity -= 1n;
    await expect(verifyQuotaCellPayment(client,transaction,source,grant,amount,fee)).rejects.toThrow('assigned QuotaCell');
  });
});
