import {expect,it} from 'vitest';
import {pudgeAllocationTotals,recoverablePoolExposure} from '../lib/trials/pudge-accounting';

it('keeps gross allocation separate from verified returns and ignores unverified balances',()=>{
  expect(pudgeAllocationTotals([
    {state:'paid',amountCkb:565,returnedShannons:'56399498210',returnTx:'confirmed-a'},
    {state:'paid',amountCkb:565,returnedShannons:'56599998210',returnTx:'confirmed-b'},
    {state:'reserved',amountCkb:565,returnedShannons:'1'},
    {state:'cancelled',amountCkb:565},
  ])).toEqual({paidCkb:1130,reservedCkb:565,grossAllocatedCkb:1695,returnedShannons:112999496420n,paidLessReturnsShannons:503580n});
});

it('resets the daily cap at UTC midnight and retains outstanding exposure',()=>{
  const rows=[
    {state:'paid' as const,amountCkb:123,reservedAt:new Date('2026-12-27T23:59:00Z'),
      returnTx:'verified-sweep',returnedShannons:'6199900000'},
    {state:'reserved' as const,amountCkb:123,reservedAt:new Date('2026-12-27T23:58:00Z')},
  ];
  expect(recoverablePoolExposure(rows,new Date('2026-12-27T23:59:59Z')))
    .toEqual({dailyCkb:246,outstandingCkb:123});
  expect(recoverablePoolExposure(rows,new Date('2026-12-28T00:00:00Z')))
    .toEqual({dailyCkb:0,outstandingCkb:123});
});

it('frees the anonymous outstanding cap only by what verifiably came back',()=>{
  const row={state:'paid' as const,amountCkb:494,testerId:null,reservedAt:new Date('2026-12-27T12:00:00Z')};
  const outstanding=(...rows:Parameters<typeof recoverablePoolExposure>[0][number][])=>
    recoverablePoolExposure(rows,new Date('2026-12-28T00:00:00Z')).outstandingCkb;
  expect(outstanding(row)).toBe(494);
  expect(outstanding({...row,returnedShannons:'8799900000'})).toBe(494);
  expect(outstanding({...row,returnTx:'campaign-change',returnedShannons:'8799900000'})).toBe(407);
  expect(outstanding({...row,returnTx:'unused-wallet',returnedShannons:'49399900000'})).toBe(1);
});
