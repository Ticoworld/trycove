import {afterEach,expect,it,vi} from 'vitest';
import {crowdCellCampaignDraft} from '../lib/trials/crowdcell-campaign-room';
import {trialEntry} from '../lib/trials/trial-entry';
import type {GuidedTrialDefinition} from '../lib/trials/room-definitions';

const draft=crowdCellCampaignDraft() as unknown as GuidedTrialDefinition;
const campaign={...draft,readiness:{...draft.readiness!,availability:'available' as const}};
const plain={id:'plain'} as GuidedTrialDefinition;
const pool='3f2b8a54-0a5e-4d1b-9b43-7d1f0e2c9a11';

afterEach(()=>vi.unstubAllEnvs());

it('tells visitors what they need before they can start',()=>{
  vi.stubEnv('TRYCOVE_RECOVERABLE_WALLET_PROFILES','');
  vi.stubEnv('TRYCOVE_CONTROLLED_FUNDING','1');
  expect(trialEntry(plain)).toBe('open');

  vi.stubEnv('TRYCOVE_FUNDED_KHIE_PACKS',`${campaign.id}|${pool}|https://crowdcell.vercel.app|session|crowdcell-create|5,plain`);
  expect(trialEntry(campaign)).toBe('open');
  expect(trialEntry(plain)).toBe('invited');
  expect(trialEntry({...campaign,readiness:{...campaign.readiness,availability:'unavailable'}})).toBe('closed');

  const transfer={id:'transfer',application:{url:'https://app.example/x'},preparedResource:{walletOnly:true},
    readiness:{availability:'available',pudge:true,expectedTransfer:{address:'ckt1x',shannons:'1'}}} as unknown as GuidedTrialDefinition;
  vi.stubEnv('TRYCOVE_FUNDED_KHIE_PACKS',`transfer|${pool}|https://app.example`);
  expect(trialEntry(transfer)).toBe('sign-in');

  // Without its wallet pool a prepared campaign can't start, whoever is asking.
  expect(trialEntry(campaign)).toBe('closed');
});
