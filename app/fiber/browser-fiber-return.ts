import {Address,Transaction,hexFrom} from '@ckb-ccc/core';
import {fiberBrowserSigner,fiberStorageKey,oneCkb} from './browser-fiber';

export const fiberReturnKey = (sessionId:string) => fiberStorageKey('trycove:fiber:testnet:return:v1',sessionId);

export async function submitFiberReturn(sessionId:string, from:string, to:string) {
  const signer = fiberBrowserSigner(sessionId);
  const client = signer.client;
  const source = await signer.getRecommendedAddressObj();
  if (source.toString() !== from || to === from || !to.startsWith('ckt1')) throw new Error('The pool or browser identity changed.');
  const target = await Address.fromString(to,client);
  const journal = fiberReturnKey(sessionId);
  const saved = localStorage.getItem(journal);
  let signed:Transaction;
  if (saved) signed = Transaction.fromBytes(saved);
  else {
    const tx = Transaction.from({});
    let total = 0n;
    for await (const cell of client.findCellsOnChain({script:source.script,scriptType:'lock',scriptSearchMode:'exact',
      filter:{scriptLenRange:[0,1],outputDataLenRange:[0,1]}},'asc',13)) {
      if (tx.inputs.length >= 12 || cell.cellOutput.type || cell.outputData !== '0x' || !cell.cellOutput.lock.eq(source.script)) {
        throw new Error('The return requires at most twelve ordinary cells belonging to this wallet.');
      }
      tx.addInput({previousOutput:cell.outPoint});
      total += cell.cellOutput.capacity;
    }
    if (total <= 61n*oneCkb) throw new Error('There is not enough spendable balance for a return and its network fee.');
    tx.addOutput({lock:target.script,capacity:total});
    const prepared = await signer.prepareTransaction(tx);
    const fee = (BigInt(prepared.toBytes().length + 4) * 2000n + 999n) / 1000n;
    if (fee > 1_000_000n || total-fee < 61n*oneCkb) throw new Error('The return cannot meet the fee or cell capacity policy.');
    prepared.outputs[0].capacity = total-fee;
    signed = await signer.signOnlyTransaction(prepared);
    localStorage.setItem(journal,hexFrom(signed.toBytes()));
  }
  if (signed.outputs.length !== 1 || !signed.outputs[0].lock.eq(target.script) || signed.outputs[0].type || signed.outputsData[0] !== '0x') {
    throw new Error('The saved return does not match this funding pool.');
  }
  const hash = signed.hash();
  const status = await client.getTransaction(hash);
  if (!status || status.status === 'unknown') {
    const submitted = await client.sendTransaction(signed);
    if (submitted !== hash) throw new Error('The Pudge return hash did not match the saved transaction.');
  } else if (status.status === 'rejected') throw new Error('Pudge rejected the saved return. Review it before any manual recovery.');
  return hash;
}
