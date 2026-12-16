import {readFile} from 'node:fs/promises';
import {Address,ClientPublicTestnet,SignerCkbPrivateKey,Transaction,hexFrom} from '@ckb-ccc/core';
import {and,asc,eq,gt,isNull} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../lib/db';
import {guidedTrialSessions,pudgeAllocations,pudgePools} from '../lib/schema';
import {checkPudge,inspectPudgeTransaction,PUDGE_RPC_URL,pudgeBalance,SHANNONS,verifyPudgeTransfer} from '../lib/trials/pudge-chain';
import {readPublicTrialPack} from '../lib/trials/trial-packs';

const configSchema=z.object({poolId:z.uuid(),expiresAt:z.iso.datetime().transform(value=>new Date(value)),
  signerKeyFile:z.string().min(1)});
const feeCap=1_000_000n;

async function main() {
  if(!process.env.DATABASE_URL||!process.argv[2]) throw new Error('Set DATABASE_URL and supply the worker configuration path.');
  const config=configSchema.parse(JSON.parse(await readFile(process.argv[2],'utf8')));
  const key=(await readFile(config.signerKeyFile,'utf8')).trim();
  if(!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error('Invalid local Pudge signer file.');
  const client=new ClientPublicTestnet({url:PUDGE_RPC_URL, fallbacks:[]});
  const signer=new SignerCkbPrivateKey(client,key);
  const source=await signer.getRecommendedAddressObj();

  await db.transaction(async tx=>{
    const [pool]=await tx.select().from(pudgePools).where(eq(pudgePools.id,config.poolId)).for('update');
    if(!pool||pool.closedAt||source.toString()!==pool.address) throw new Error('The signer must match the open dedicated Pudge pool.');
    const reservations=await tx.select().from(pudgeAllocations).where(and(eq(pudgeAllocations.poolId,pool.id),eq(pudgeAllocations.state,'reserved'))).orderBy(asc(pudgeAllocations.reservedAt));
    const pending=reservations.find(allocation=>allocation.signedPayout);
    if(!pending&&Date.now()>=config.expiresAt.getTime()) {
      console.log('Pudge pool signing window expired.');
      return;
    }
    if(!pending&&!reservations.length) {
      console.log('No Pudge payouts are reserved.');
      return;
    }
    await checkPudge();
    if(pending?.signedPayout) {
      const payment=Transaction.fromBytes(pending.signedPayout);
      const hash=payment.hash();
      const recipient=await Address.fromString(pending.address,client);
      await enforcePayout(payment,client,source.script,recipient.script,BigInt(pending.amountCkb)*SHANNONS);
      const status=await inspectPudgeTransaction(hash);
      if(status.status==='committed'&&status.confirmations>=6) {
        await verifyPudgeTransfer({hash,index:0,from:pool.address,to:pending.address,after:pending.reservedAt,amount:BigInt(pending.amountCkb)*SHANNONS});
        await tx.update(pudgeAllocations).set({state:'paid',payoutTx:hash,outputIndex:0,signedPayout:null}).where(eq(pudgeAllocations.sessionId,pending.sessionId));
        console.log('Pudge payout reconciled',hash);
      } else if(status.status==='unknown'&&Date.now()<config.expiresAt.getTime()) {
        const sent=await client.sendTransaction(payment);
        if(sent!==hash) throw new Error('Pudge returned a different payout hash.');
        console.log('Pudge payout submitted',hash);
      } else {
        console.log('Pudge payout awaiting reconciliation',hash,status.status);
      }
      return;
    }

    const room=await readPublicTrialPack(pool.packId,tx);
    if(room?.pack.state!=='published'||room.pack.publishedVersion!==pool.packVersion) {
      console.log('Pudge pool trial version is no longer accepting automatic payouts.');
      return;
    }
    const cutoff=new Date(Date.now()-24*60*60*1000);
    const [allocation]=await tx.select({sessionId:pudgeAllocations.sessionId,address:pudgeAllocations.address,amountCkb:pudgeAllocations.amountCkb})
      .from(pudgeAllocations).innerJoin(guidedTrialSessions,eq(guidedTrialSessions.id,pudgeAllocations.sessionId))
      .where(and(eq(pudgeAllocations.poolId,pool.id),eq(pudgeAllocations.state,'reserved'),
        gt(guidedTrialSessions.startedAt,cutoff),isNull(guidedTrialSessions.completedAt)))
      .orderBy(asc(pudgeAllocations.reservedAt)).limit(1);
    if(!allocation) {
      console.log('Reserved payouts need builder review because their sessions are no longer eligible.');
      return;
    }
    const balance=await pudgeBalance(pool.address);
    if(balance>BigInt(pool.budgetCkb)*SHANNONS+SHANNONS) throw new Error('Dedicated balance exceeds the pool budget plus one CKB for fees.');

    const recipient=await Address.fromString(allocation.address,client);
    const amount=BigInt(allocation.amountCkb)*SHANNONS;
    const payment=Transaction.from({});
    payment.addOutput({lock:recipient.script,capacity:amount});
    await payment.completeInputsByCapacity(signer);
    await payment.completeFeeBy(signer,2000n);
    await enforcePayout(payment,client,source.script,recipient.script,amount);
    const signed=await signer.signTransaction(payment);
    await tx.update(pudgeAllocations).set({signedPayout:hexFrom(signed.toBytes())}).where(eq(pudgeAllocations.sessionId,allocation.sessionId));
    console.log('Pudge payout prepared',signed.hash());
  });
}

async function enforcePayout(payment:Transaction,client:ClientPublicTestnet,source:Address['script'],recipient:Address['script'],amount:bigint) {
  const target=payment.outputs[0];
  if(!target||payment.inputs.length<1||payment.inputs.length>12||payment.outputs.length>2||target.capacity!==amount||
    !target.lock.eq(recipient)||payment.outputs.some((output,index)=>output.type||payment.outputsData[index]!=='0x'||(index>0&&!output.lock.eq(source)))) {
    throw new Error('Pudge payout shape is outside the allowed policy.');
  }
  const inputs=await Promise.all(payment.inputs.map(input=>client.getCell(input.previousOutput)));
  if(inputs.some(cell=>!cell||cell.cellOutput.type||cell.outputData!=='0x'||!cell.cellOutput.lock.eq(source))) throw new Error('Pudge payout requires ordinary cells from the dedicated signer.');
  const fee=await payment.getFee(client);
  if(fee<=0n||fee>feeCap) throw new Error('Pudge payout exceeds the fee policy.');
}

main().then(()=>process.exit(0)).catch(error=>{console.error(error instanceof Error?error.message:'Pudge worker failed.');process.exit(1);});
