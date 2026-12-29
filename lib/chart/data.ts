import {cache} from 'react';
import {getProblemMapOverview} from '../problem-map-data';
import {trialEntry} from '../trials/trial-entry';
import {listPublishedTrials} from '../trials/trial-packs';
import {COVE_AREAS, type AreaCounts} from './cove';

export type CoveProduct = {id: string; name: string; area?: string};
export type CoveTrial = {id: string; productId: string; name: string; description: string; steps: {title: string; text: string}[]; needs: string[]; network: string; open: boolean};
export type CoveData = {counts: AreaCounts; products: CoveProduct[]; trials: CoveTrial[]};

/** The homepage has room for one sentence of each step. The trial itself shows the full instructions. */
const firstSentence = (text: string) => /^.*?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text.trim();

/** Live catalogue and open trials, shaped for drawing. Shared by every chart in one request. */
export const getCoveData = cache(async (): Promise<CoveData> => {
  const [overview, rooms] = await Promise.all([getProblemMapOverview(), listPublishedTrials()]);
  const counts: AreaCounts = Object.fromEntries(COVE_AREAS.map(area => [area.slug, 0]));
  const products = overview.projects.map(project => {
    const memberships = overview.memberships.get(project.id);
    for (const slug of memberships?.keys() ?? []) if (slug in counts) counts[slug] += 1;
    return {id: project.id, name: project.name, area: COVE_AREAS.find(area => memberships?.has(area.slug))?.slug};
  });
  const trials = rooms.map(room => ({open: trialEntry(room) === 'open',
    id: room.id, productId: room.product.id, name: room.product.name, description: room.description ?? '',
    steps: room.tasks.map(task => ({title: task.title, text: firstSentence(task.instructions)})), needs: [...room.prerequisites ?? []], network: room.application.network,
  }));
  return {counts, products, trials};
});
