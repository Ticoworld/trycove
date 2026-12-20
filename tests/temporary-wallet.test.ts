import {describe,expect,it} from 'vitest';
import {ckbToShannons,withTemporaryWalletLock} from '../lib/trials/temporary-wallet';

describe('temporary wallet policy primitives',()=>{
  it('converts bounded whole CKB amounts',()=>{expect(ckbToShannons(61)).toBe(6_100_000_000n);expect(()=>ckbToShannons(1.2)).toThrow()});
  it('serializes concurrent operations for one identity',async()=>{const order:string[]=[];await Promise.all([withTemporaryWalletLock('same',async()=>{order.push('a');await new Promise(r=>setTimeout(r,10));order.push('b')}),withTemporaryWalletLock('same',async()=>order.push('c'))]);expect(order).toEqual(['a','b','c'])});
});
