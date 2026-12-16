import {describe, expect, it} from 'vitest';
import {updateCoordination} from '../lib/trials/coordinated';

const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';

describe('coordinated trials', () => {
  it('assigns distinct roles and holds outcomes until both participants release the shared start', () => {
    const joinedFirst = updateCoordination({roles: [null, null]}, first, {kind: 'join', role: 0}, 1000);
    expect(() => updateCoordination(joinedFirst, first, {kind: 'join', role: 1}, 1000)).toThrow();
    expect(() => updateCoordination(joinedFirst, second, {kind: 'ready', role: 0}, 1000)).toThrow();

    const joined = updateCoordination(joinedFirst, second, {kind: 'join', role: 1}, 1000);
    const waiting = updateCoordination(joined, first, {kind: 'ready', role: 0}, 2000);
    expect(waiting.releaseAt).toBeUndefined();
    const released = updateCoordination(waiting, second, {kind: 'ready', role: 1}, 3000);
    expect(released.releaseAt).toBe(18_000);

    const record = {kind: 'record', role: 1, outcome: 'Rebuilt after the first pledge'} as const;
    expect(() => updateCoordination(released, second, record, 17_999)).toThrow();
    const recorded = updateCoordination(released, second, record, 18_000);
    expect(recorded.roles[1]?.outcome).toBe(record.outcome);
    expect(() => updateCoordination(recorded, second, record, 18_001)).toThrow();
  });

  it('reserves the automated observer role and releases when the tester is ready', () => {
    const observerHash = '0x' + 'a'.repeat(64);
    const joined = updateCoordination({roles: [null, null], observerHash}, first, {kind: 'join', role: 0}, 1000);
    expect(() => updateCoordination(joined, second, {kind: 'join', role: 1}, 1000)).toThrow();
    expect(updateCoordination(joined, first, {kind: 'ready', role: 0}, 2000).releaseAt).toBe(17_000);
  });
});
