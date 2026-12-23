export const CKB_WORKBENCH_RECIPE = 'ordinary-cell-transfer/v1';
export const WORKBENCH_FEE = 10_000n;
export const WORKBENCH_CAPACITY = 12_300_000_000n;
export const MIN_ORDINARY_CELL = 6_100_000_000n;

export function parseWorkbenchIntent(value: unknown) {
  if (!value || typeof value !== 'object' || !('amount' in value) || !('destination' in value)) {
    throw new Error('Enter an amount and choose a prepared destination.');
  }
  const {amount, destination} = value;
  if (typeof amount !== 'string' || !/^\d{1,3}(?:\.\d{1,8})?$/.test(amount) || (destination !== 'receiver' && destination !== 'self')) {
    throw new Error('Use a CKB amount with up to eight decimals and a prepared destination.');
  }
  const [whole, fraction = ''] = amount.split('.');
  const shannons = BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, '0'));
  if (shannons < MIN_ORDINARY_CELL || WORKBENCH_CAPACITY - shannons - WORKBENCH_FEE < MIN_ORDINARY_CELL) {
    throw new Error('The destination and change cells each need at least 61 CKB after the fee.');
  }
  return {destination, shannons: shannons.toString()};
}

export type WorkbenchIntent = ReturnType<typeof parseWorkbenchIntent>;
export type WorkbenchCell = {
  status: string;
  txHash: string;
  index: string;
  shannons: string;
  lock: string;
  data: '0x';
};
export type WorkbenchDraft = {
  hash: string;
  intent: WorkbenchIntent;
  outputs: WorkbenchCell[];
  fee: string;
};
export type WorkbenchState = {
  phase: 'idle' | 'preparing' | 'resetting' | 'ready' | 'running' | 'retry' | 'review' | 'committed' | 'expired' | 'failed';
  genesis?: string;
  source?: string;
  receiver?: string;
  cells?: WorkbenchCell[];
  draft?: WorkbenchDraft;
  result?: {hash: string; block: string; height: string; sha256: string};
};
