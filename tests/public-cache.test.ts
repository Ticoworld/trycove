import {expect, it} from 'vitest';
import {pack, publicData, refreshPublicData, unpack} from '../lib/public-cache';

it('gives back dates, maps and sets as they were, however deep', () => {
  const value = {at: new Date(5), nothing: null, list: [new Map([['a', [{seen: new Date(9)}]]])], ids: new Set(['x', 'y'])};
  expect(unpack(pack(value))).toEqual(value);
  expect(unpack(pack(new Map([['k', new Set([1])]])))).toEqual(new Map([['k', new Set([1])]]));
});

it('reads straight from the source outside Next.js', async () => {
  let reads = 0;
  const load = publicData('test', async (id: string) => `${id}${++reads}`);
  expect([await load('a'), await load('a')]).toEqual(['a1', 'a2']);
  expect(() => refreshPublicData()).not.toThrow();
});
