import {expect,it} from 'vitest';
import {pudgeAllocationTotals} from '../lib/trials/pudge-accounting';

it('keeps gross allocation separate from verified returns and ignores unverified balances',()=>{
  expect(pudgeAllocationTotals([
    {state:'paid',amountCkb:565,returnedShannons:'56399498210',returnTx:'confirmed-a'},
    {state:'paid',amountCkb:565,returnedShannons:'56599998210',returnTx:'confirmed-b'},
    {state:'reserved',amountCkb:565,returnedShannons:'1'},
    {state:'cancelled',amountCkb:565},
  ])).toEqual({paidCkb:1130,reservedCkb:565,grossAllocatedCkb:1695,returnedShannons:112999496420n,paidLessReturnsShannons:503580n});
});
