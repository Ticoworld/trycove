import {expect, it} from 'vitest';
import {siblingLabel, trialLabel} from '../lib/trials/trial-label';

const room = (id: string, product: string, app = product) => ({id, product: {id: product, name: product}, application: {name: app}});

it('names two trials of one app apart', () => {
  const rooms = [room('quotacell-pocket-walkthrough', 'QuotaCell'), room('quotacell-pudge-feedback', 'QuotaCell', 'QuotaCell public app')];
  const labels = rooms.map(item => siblingLabel(item, rooms));
  expect(labels.every(Boolean)).toBe(true);
  expect(new Set(labels).size).toBe(2);
});

it('leaves an app with one trial alone, and falls back to the application name', () => {
  const only = room('a', 'Crowns', 'Crowns arena');
  expect(siblingLabel(only, [only, room('b', 'Owl')])).toBeUndefined();
  expect(trialLabel(only)).toBe('Crowns arena');
  expect(trialLabel(room('b', 'Owl'))).toBeUndefined();
});
