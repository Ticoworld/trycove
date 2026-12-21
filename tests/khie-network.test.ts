import {describe, expect, it} from 'vitest';
import {waitForKhieAdvertisedAddress} from '../lib/trials/khie-network';

describe('Khie reservation boundary', () => {
  it('waits for the delayed circuit address before publishing an endpoint', async () => {
    let reads = 0;
    await waitForKhieAdvertisedAddress(() => ++reads > 2 ? ['circuit'] : [], 500);
    expect(reads).toBeGreaterThanOrEqual(3);
  });

  it('fails closed when reservation never advertises an address', async () => {
    await expect(waitForKhieAdvertisedAddress(() => [], 10)).rejects.toThrow('no advertised address');
  });
});
