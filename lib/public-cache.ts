import {cache} from 'react';
import {unstable_cache, updateTag} from 'next/cache';

const TAG = 'public-data', SECONDS = 60;

/** The saved copy is text. Dates, maps and sets come back as what they were. */
export const pack = (value: unknown) => JSON.stringify(value, function (this: Record<string, unknown>, key, after) {
  const before = this[key];
  if (before instanceof Date) return {$: 'date', v: before.getTime()};
  if (before instanceof Map) return {$: 'map', v: [...before]};
  if (before instanceof Set) return {$: 'set', v: [...before]};
  return after;
});
export const unpack = <T>(text: string): T => JSON.parse(text, (_, value) => {
  if (value?.$ === 'date') return new Date(value.v);
  if (value?.$ === 'map') return new Map(value.v);
  if (value?.$ === 'set') return new Set(value.v);
  return value;
}) as T;

/**
 * Keeps a public answer from the database for a minute and shares it between visitors, so most visits ask it nothing.
 * Only for what everybody may see. Never put anything in here that depends on who is asking, nor free text they typed:
 * the arguments are part of the key. After the minute the next visitor still gets the saved copy while a new one is made.
 */
export function publicData<A extends (string | boolean | undefined)[], T>(name: string, load: (...args: A) => Promise<T>) {
  // These settings decide what is public, so a copy made under one never answers for another.
  const isolatedPreview = process.env.TRYCOVE_MANAGED_PREVIEW_REQUIRED==='1' ? process.env.VERCEL_URL : undefined;
  const key = [name, 'v1', process.env.TRYCOVE_QUALIFIED_PREVIEW ?? '', process.env.TRYCOVE_INCLUDE_PUBLISHED_LEGACY ?? '', ...(isolatedPreview ? [isolatedPreview] : [])];
  // Scripts and tests run outside Next.js, where there is nowhere to keep a copy.
  if (!process.env.NEXT_RUNTIME) return cache(load);
  const saved = unstable_cache(async (...args: A) => pack(await load(...args)), key, {tags: [TAG], revalidate: SECONDS});
  return cache(async (...args: A): Promise<T> => unpack<T>(await saved(...args)));
}

/** Call from a server action after changing anything the public can see. The next visitor waits for the new answer. */
export function refreshPublicData() {
  if (process.env.NEXT_RUNTIME) updateTag(TAG);
}
