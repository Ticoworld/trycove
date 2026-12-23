import {SHANNONS} from './pudge-chain';

type Allocation = {state:'reserved'|'paid'|'cancelled';amountCkb:number;returnTx?:string|null;returnedShannons?:string|null};

export function pudgeAllocationTotals(allocations:readonly Allocation[]) {
  let paidCkb=0, reservedCkb=0, returnedShannons=0n;
  for (const row of allocations) {
    if (row.state==='reserved') reservedCkb+=row.amountCkb;
    if (row.state==='paid') {
      paidCkb+=row.amountCkb;
      if (row.returnTx && row.returnedShannons) returnedShannons+=BigInt(row.returnedShannons);
    }
  }
  return {paidCkb,reservedCkb,grossAllocatedCkb:paidCkb+reservedCkb,returnedShannons,
    paidLessReturnsShannons:BigInt(paidCkb)*SHANNONS-returnedShannons};
}
