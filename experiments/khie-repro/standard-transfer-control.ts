import {SignerCkbPrivateKey, Transaction, type TransactionLike} from '@ckb-ccc/core';
import {readFile, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {checkPudge, inspectPudgeTransaction, pudgeBalance} from '../../lib/trials/pudge-chain';
import {signTemporaryWalletTransaction} from '../../lib/trials/temporary-wallet';
import {client, qualificationWallet, withTrycoveKhie} from './qualification-khie';

export const delegateAddress = 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqfsc9ptjvdssqgz99jxqeda4evy075hmrckq9tjx';
export const ownerAddress = 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq0ymwz3kxzfhsrsxlkqkgyzc8uqzwl8qtcpwq8sy';
const qualification = 'phase1-pudge';
const journal = join(homedir(), '.trycove', qualification, 'standard-transfer.json');
const amount = 6_100_000_000n;
const fee = 100_000n;

class TrialSigner extends SignerCkbPrivateKey {
  override async signOnlyTransaction(transaction: TransactionLike) {
    return signTemporaryWalletTransaction({
      resourceId: qualification,
      privateKey: this.privateKey,
      transaction,
      client,
      policy:{expiresAt:new Date(Date.now()+60_000),maxSpendShannons:amount,maxFeeShannons:fee},
    });
  }
}

async function main() {
  await checkPudge();
  const balances = await Promise.all([pudgeBalance(delegateAddress),pudgeBalance(ownerAddress)]);
  console.log(JSON.stringify({stage:'funding',delegate:balances[0].toString(),owner:balances[1].toString()}));
  let signed: Transaction;
  const previous = await readFile(journal,'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (previous) {
    signed = Transaction.fromBytes(JSON.parse(previous).transaction);
  } else {
    const key = await qualificationWallet(qualification,delegateAddress);
    const signer = new TrialSigner(client,key.privateKey);
    const address = await signer.getRecommendedAddressObj();
    const page = await client.findCellsPaged({script:address.script,scriptType:'lock',scriptSearchMode:'exact'},'asc',10);
    const source = page.cells.find(cell => !cell.cellOutput.type && cell.outputData === '0x' && cell.cellOutput.capacity >= amount*2n+fee);
    if (!source) throw new Error('No ordinary delegate cell can cover both outputs and fee.');
    const prepared = await signer.prepareTransaction(Transaction.from({
      inputs:[{previousOutput:source.outPoint}],
      outputs:[{capacity:amount,lock:address.script},{capacity:source.cellOutput.capacity-amount-fee,lock:address.script}],
      outputsData:['0x','0x'],
    }));
    let approved = false;
    signed = await withTrycoveKhie(signer, transaction => {
      if (approved || transaction.toHex() !== prepared.toHex()) return false;
      approved = true;
      return true;
    },async connector => {
      if (await connector.getRecommendedAddress() !== delegateAddress) throw new Error('Khie returned an unexpected account.');
      return connector.signOnlyTransaction(prepared);
    });
    if (signed.hash() !== prepared.hash() || signed.toHex() === prepared.toHex()) throw new Error('Khie returned an unexpected signed transaction.');
    await writeFile(journal,JSON.stringify({transaction:signed.toHex()}),{flag:'wx',mode:0o600});
    console.log(JSON.stringify({stage:'signed-through-trycove-khie',hash:signed.hash()}));
  }
  const hash = signed.hash();
  const initial = await inspectPudgeTransaction(hash);
  if (initial.status === 'unknown') {
    await client.estimateCycles(signed);
    const submitted = await client.sendTransaction(signed);
    if (submitted !== hash) throw new Error('Pudge returned a different transaction hash.');
    console.log(JSON.stringify({stage:'submitted',hash}));
  } else if (!['pending','proposed','committed'].includes(initial.status)) {
    throw new Error('Unexpected Pudge transaction status: '+initial.status);
  } else {
    console.log(JSON.stringify({stage:'reconciling',hash,status:initial.status}));
  }
  for (let attempt=0; attempt<45; attempt++) {
    const receipt = await inspectPudgeTransaction(hash,{address:delegateAddress,shannons:amount.toString()});
    if (receipt.status === 'committed' && receipt.confirmations >= 2) {
      if (receipt.expectedAction !== 'matched') throw new Error('Independent Pudge receipt did not match the transfer.');
      console.log(JSON.stringify({stage:'confirmed',hash,...receipt,fee:fee.toString()}));
      return;
    }
    if (receipt.status === 'rejected') throw new Error('Pudge rejected the transfer.');
    await new Promise(resolve => setTimeout(resolve,4_000));
  }
  throw new Error('Pudge confirmation is pending. Rerun to resume the journaled transaction.');
}

if (process.argv[1]?.endsWith('standard-transfer-control.ts')) {
  main().catch(error => {console.error(error);process.exitCode=1;});
}
