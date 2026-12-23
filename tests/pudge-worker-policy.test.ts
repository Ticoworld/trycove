import {Address,ClientPublicTestnet} from '@ckb-ccc/core';
import {expect,it,vi} from 'vitest';
import {assertPudgeSigner,assertPudgeSpend,canSendPudge,enforcePudgePayment} from '../lib/trials/pudge-worker-policy';

it('isolates the signer, caps total spending and stops sends after revocation or expiry',()=>{
  const pool={address:'dedicated',closedAt:null,hostedRevokedAt:null,hostedExpiresAt:new Date(2000),budgetCkb:122,allocationCkb:61};
  expect(()=>assertPudgeSigner(pool,'other')).toThrow('signer');
  expect(()=>assertPudgeSigner({...pool,closedAt:new Date()},'dedicated')).toThrow('signer');
  expect(()=>assertPudgeSigner(pool,'dedicated')).not.toThrow();
  expect(canSendPudge(pool,new Date(3000),1999)).toBe(true);
  expect(canSendPudge(pool,new Date(3000),2000)).toBe(false);
  expect(canSendPudge({...pool,hostedRevokedAt:new Date(1000)},new Date(3000),1500)).toBe(false);
  const rows=[{state:'paid',amountCkb:61},{state:'reserved',amountCkb:61}] as const;
  expect(()=>assertPudgeSpend(pool,rows)).not.toThrow();
  expect(()=>assertPudgeSpend(pool,[...rows,{state:'reserved',amountCkb:61}])).toThrow('spending');
  expect(()=>assertPudgeSpend(pool,[{state:'reserved',amountCkb:62}])).toThrow('spending');
});

it('rejects foreign inputs, redirected change and excessive fees',async()=>{
  const client=new ClientPublicTestnet();
  const script=(byte:string)=>Address.fromScript({codeHash:'0x'+'ab'.repeat(32),hashType:'type',args:'0x'+byte.repeat(20)},client).script;
  const source=script('01'),recipient=script('02'),foreign=script('03');
  const payment={outputs:[{lock:recipient,capacity:61n,type:null},{lock:source,capacity:70n,type:null}],outputsData:['0x','0x'],
    inputs:[{previousOutput:{}}]};
  const rpc={getCell:vi.fn().mockResolvedValue({cellOutput:{lock:source,type:null,capacity:231n},outputData:'0x'})};
  const enforce=()=>enforcePudgePayment(payment as never,rpc as never,source,recipient,61n);
  await expect(enforce()).resolves.toBeUndefined();
  payment.outputs[1].lock=foreign;
  await expect(enforce()).rejects.toThrow('shape');
  payment.outputs[1].lock=source;
  rpc.getCell.mockResolvedValueOnce({cellOutput:{lock:foreign,type:null},outputData:'0x'});
  await expect(enforce()).rejects.toThrow('dedicated signer');
  rpc.getCell.mockResolvedValueOnce({cellOutput:{lock:source,type:null,capacity:1_000_132n},outputData:'0x'});
  await expect(enforce()).rejects.toThrow('fee policy');
});
