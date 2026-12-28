import {SHANNONS} from './pudge-chain';

type Allocation = {state:'reserved'|'paid'|'cancelled';amountCkb:number;returnTx?:string|null;returnedShannons?:string|null;testerId?:string|null};

export function recoverablePoolExposure(allocations:readonly (Allocation&{reservedAt:Date})[],now=new Date()) {
  const utcDay=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
  let dailyCkb=0, outstandingCkb=0;
  for(const row of allocations){
    if(row.state==='cancelled')continue;
    if(row.reservedAt.getTime()>=utcDay)dailyCkb+=row.amountCkb;
    if(row.state==='reserved'||!row.returnTx||!row.returnedShannons)outstandingCkb+=row.amountCkb;
    // An anonymous campaign keeps its deposit after the change returns, so only verified returns free the cap.
    else if(row.testerId===null)outstandingCkb+=Number((BigInt(row.amountCkb)*SHANNONS-BigInt(row.returnedShannons)+SHANNONS-1n)/SHANNONS);
  }
  return {dailyCkb,outstandingCkb};
}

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
