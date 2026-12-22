import {Address, ClientPublicTestnet, SignerCkbPrivateKey, Transaction, type TransactionLike} from '@ckb-ccc/core';
import {checkPudge,PUDGE_RPC_URL} from './pudge-chain';
import {verifyQuotaCellPayment,type QuotaCellWalletGrant} from './quotacell-wallet-grant';

const SHANNONS = 100_000_000n;
const locks = new Map<string, Promise<void>>();

export type TemporaryWalletPolicy = {
  expiresAt: Date;
  maxSpendShannons: bigint;
  maxFeeShannons: bigint;
};

export async function withTemporaryWalletLock<T>(resourceId: string, operation: () => Promise<T>): Promise<T> {
  const previous = locks.get(resourceId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>(resolve => { release = resolve; });
  const chain = previous.then(() => current);
  locks.set(resourceId, chain);
  await previous;
  try { return await operation(); } finally {
    release();
    if (locks.get(resourceId) === chain) locks.delete(resourceId);
  }
}

/** Sign only a fully formed testnet transaction after checking its spend envelope. */
export async function signTemporaryWalletTransaction(input: {
  resourceId: string;
  privateKey: `0x${string}`;
  transaction: TransactionLike;
  policy: TemporaryWalletPolicy;
  client?: ClientPublicTestnet;
  quotaCellGrant?: QuotaCellWalletGrant;
  expectedTransfer?: {address:string;shannons:string};
}) {
  return withTemporaryWalletLock(input.resourceId, async () => {
    const now = Date.now();
    if (input.policy.expiresAt.getTime() <= now) throw new Error('Temporary wallet access has expired.');
    if (input.policy.maxSpendShannons < 0n || input.policy.maxFeeShannons < 0n) throw new Error('Invalid wallet policy.');
    const client = input.client ?? (input.quotaCellGrant || input.expectedTransfer
      ? new ClientPublicTestnet({url:PUDGE_RPC_URL,fallbacks:[]}) : new ClientPublicTestnet());
    const signer = new SignerCkbPrivateKey(client, input.privateKey);
    const transaction = Transaction.from(input.transaction);
    if (!transaction.inputs.length || transaction.inputs.length > 32 || !transaction.outputs.length || transaction.outputs.length !== transaction.outputsData.length)
      throw new Error('Transaction shape is outside the temporary-wallet policy.');
    const source = (await signer.getRecommendedAddressObj()).script;
    if (input.quotaCellGrant) {
      await checkPudge();
      await verifyQuotaCellPayment(client,transaction,source,input.quotaCellGrant,
        input.policy.maxSpendShannons,input.policy.maxFeeShannons);
      const signed = await signer.signOnlyTransaction(transaction);
      await client.estimateCycles(signed);
      if (input.policy.expiresAt.getTime() <= Date.now()) throw new Error('Temporary wallet access has expired.');
      return signed;
    }
    const cells = await Promise.all(transaction.inputs.map(input => client.getCell(input.previousOutput)));
    if (cells.some(cell => !cell || cell.cellOutput.type || cell.outputData !== '0x' || !cell.cellOutput.lock.eq(source)))
      throw new Error('Transaction input is outside the assigned temporary identity.');
    const inputCapacity = cells.reduce((total, cell) => total + (cell?.cellOutput.capacity ?? 0n), 0n);
    const outputCapacity = transaction.outputs.reduce((total, output) => total + output.capacity, 0n);
    const fee = inputCapacity - outputCapacity;
    const spend = transaction.outputs.filter(output => !output.lock.eq(source)).reduce((total, output) => total + output.capacity, 0n);
    if (fee <= 0n || fee > input.policy.maxFeeShannons || spend > input.policy.maxSpendShannons || outputCapacity > inputCapacity)
      throw new Error('Transaction exceeds the temporary-wallet spending policy.');
    if (input.expectedTransfer) {
      const recipient = (await Address.fromString(input.expectedTransfer.address,client)).script;
      const payments = transaction.outputs.filter(output=>!output.lock.eq(source));
      if (payments.length!==1 || !payments[0].lock.eq(recipient) || payments[0].capacity!==BigInt(input.expectedTransfer.shannons) ||
          transaction.outputs.some((output,index)=>output.type || transaction.outputsData[index]!=='0x'))
        throw new Error('This trial wallet can only sign the configured Pudge transfer.');
      await checkPudge();
      if (input.policy.expiresAt.getTime()<=Date.now()) throw new Error('Temporary wallet access has expired.');
    }
    return signer.signOnlyTransaction(transaction);
  });
}

export const ckbToShannons = (amount: number) => {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Amount must be a non-negative whole CKB value.');
  return BigInt(amount) * SHANNONS;
};
