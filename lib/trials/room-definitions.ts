import {z} from 'zod';

export const PRODUCT_WORKSPACE_REQUEST_VERIFICATION =
  'Entered through an authorized product workspace. Independent confirmation has not been recorded.';
export const ORGANIZER_REQUEST_VERIFICATION =
  'Entered by a Trycove organizer. Builder participation has not been confirmed.';
export function requestOriginLabel(request:{kind:'builder-declared'|'externally-sourced';verification?:string}) {
  if(request.kind==='externally-sourced') return 'Publicly sourced request. Product team participation has not been confirmed.';
  if(request.verification===ORGANIZER_REQUEST_VERIFICATION) return 'Request entered by a Trycove organizer. Product team participation has not been confirmed.';
  return 'Request entered through the product workspace. Independent confirmation has not been recorded.';
}

const text = z.string().trim().min(1).max(2000);
const https = z.string().url().max(2048).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
});
export const trialSlug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);
const launch = z.object({name: text, url: https});
// PG04B's local receiver needs an origin in the application snapshot.
const applicationUrl = z.string().url().max(2048).refine(value => {
  if (https.safeParse(value).success) return true;
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL || process.env.NETLIFY ||
    process.env.TRYCOVE_PLAYGROUND_LOCAL !== '1') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' && url.hostname === '127.0.0.1' &&
      !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
});
const task = z.object({
  id: trialSlug, title: text, instructions: text, observe: z.array(text).min(1).max(12),
  expected: text.optional(),
  guide: z.array(text).max(12).optional(),
  launch: launch.optional(),
});
const fields = z.object({
  testingMode: z.literal('browser_guided').default('browser_guided'),
  readiness: z.object({
    devices: z.array(z.enum(['desktop','mobile'])).min(1).max(2),
    wallet: z.enum(['none','browser-extension','mobile-wallet','provider-identity']),
    walletName: z.string().trim().min(1).max(100).optional(),
    availability: z.enum(['available','intermittent','unavailable']),
    pudge: z.boolean(),
    pudgePreparation: z.object({
      spendCkb: z.number().int().min(0).max(100000),
      reserveCkb: z.number().int().min(0).max(100000),
      feeCkb: z.number().int().min(0).max(100000),
      instructions: z.string().trim().min(1).max(1000).optional(),
    }).optional(),
    expectedTransfer: z.object({
      address:z.string().regex(/^ckt1[0-9a-z]{20,250}$/),
      shannons:z.string().regex(/^[1-9][0-9]{0,18}$/),
    }).optional(),
  }).optional(),
  preparedResource: z.object({
    description: text,
    allocationMinutes: z.number().int().min(1).max(10080),
    assignOnStart: z.boolean().optional(),
    walletOnly: z.boolean().optional(),
    transactionPolicy: z.literal('crowdcell-create').optional(),
    applicationId: trialSlug.optional(),
    claimLabel: text.optional(),
    launchLabel: text.optional(),
  }).optional(),
  application: launch.extend({
    url: applicationUrl,
    network: text, version: text,
    relatedApps: z.array(launch.extend({role: text})).max(12).default([]),
  }),
  tasks: z.array(task).min(1).max(12).refine(tasks => new Set(tasks.map(item => item.id)).size === tasks.length, 'Task IDs must be unique.'),
  safety: z.array(text).min(1).max(12),
});
const guideLimit = (definition: z.infer<typeof fields>, context: z.RefinementCtx) => {
  if (definition.preparedResource && definition.tasks.reduce((count, item) => count + Math.max(1, item.guide?.length ?? 0), 0) > 12)
    context.addIssue({code: z.ZodIssueCode.custom, path: ['tasks'], message: 'An integrated guide can contain at most 12 instructions.'});
  if (!definition.preparedResource?.walletOnly) return;
  const url = URL.parse(definition.application.url);
  if (definition.preparedResource.applicationId || definition.readiness?.wallet !== 'mobile-wallet' ||
      !definition.readiness.pudge || (!definition.readiness.expectedTransfer && !definition.preparedResource.transactionPolicy) ||
      url?.protocol !== 'https:' || url.search || url.hash)
    context.addIssue({code: 'custom', path: ['preparedResource', 'walletOnly'],
      message: 'Wallet-only access needs a public HTTPS app, a Khie wallet, and an expected Pudge transfer.'});
};

export const DraftSchema = fields.extend({
  id: trialSlug,
  productId: text,
  description: text,
  prerequisites: z.array(text).max(20),
  request: z.discriminatedUnion('kind', [
    z.object({kind: z.literal('builder-declared'), text}),
    z.object({kind: z.literal('externally-sourced'), evidenceId: z.number().int().positive()}),
  ]),
}).superRefine(guideLimit);
export const DefinitionSchema = fields.extend({
  id: trialSlug,
  version: text,
  product: z.object({id: text, name: text}),
  problemMap: z.object({slug: text, opportunityId: text, sourceUrl: https}).optional(),
  description: text.optional(),
  prerequisites: z.array(text).max(20).optional(),
  request: z.object({
    kind: z.enum(['builder-declared','externally-sourced']),
    text,
    sourceUrl: https.optional(),
    revision: z.string().nullable().optional(),
    verification: z.string().optional(),
  }).optional(),
}).superRefine(guideLimit);
export type GuidedTrialDefinition = z.infer<typeof DefinitionSchema>;
export type GuidedTrialStatus = 'completed' | 'failed' | 'stuck' | 'skipped';

export function pudgePreparationTotal(preparation: NonNullable<NonNullable<GuidedTrialDefinition['readiness']>['pudgePreparation']>) {
  return preparation.spendCkb + preparation.reserveCkb + preparation.feeCkb;
}

export function isPudgeTrial(definition: GuidedTrialDefinition) {
  return definition.readiness?.pudge ?? /^(?:CKB\s+)?Pudge(?:\s+testnet)?$/i.test(definition.application.network.trim());
}
