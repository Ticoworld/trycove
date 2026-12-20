/**
 * The cove: one piece of geography shared by the homepage dive, the map and product pages.
 *
 * Positions are in chart units. x runs left to right, z runs from the far shore to the near shore.
 * Water gets deeper where more products are recorded, so the shape of the seabed comes from the catalogue.
 * Everything here is pure and safe to import from client code.
 */

export type CoveArea = {slug: string; name: string; x: number; z: number};

export const COVE_AREAS: readonly CoveArea[] = [
  {slug: 'developer-tools', name: 'Build apps', x: -0.2, z: 0.2},
  {slug: 'accounts-identity', name: 'Identity and wallets', x: 4.7, z: -4.6},
  {slug: 'payments-checkout', name: 'Payments', x: -5, z: -4.5},
  {slug: 'trading-markets', name: 'Trading', x: 5.6, z: 4},
  {slug: 'digital-assets', name: 'Digital assets', x: -5.2, z: 5.9},
  {slug: 'chain-data-indexing', name: 'Chain data', x: -0.2, z: -6.6},
  {slug: 'funding-community', name: 'Funding', x: 1, z: 7.3},
  {slug: 'contract-safety', name: 'Safety', x: -6.3, z: 0.9},
  {slug: 'cross-chain', name: 'Cross-chain', x: 6.9, z: -0.4},
];

/** Products nobody has been able to place yet lie outside the cove, in open water. */
export const ADRIFT = {slug: 'unclassified', name: 'Not placed yet', x: 10.6, z: 8.2} as const;

export type AreaCounts = Record<string, number>;

const {sin, cos, exp, sqrt, floor, min, max, hypot} = Math;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = min(1, max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Repeatable noise: the same place always gets the same value, on the server and in the browser. */
export const noise = (x: number, y: number) => {
  const s = sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - floor(s);
};
const value = (x: number, y: number) => {
  const i = floor(x), j = floor(y), f = x - i, g = y - j;
  const a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g);
  return mix(mix(noise(i, j), noise(i + 1, j), a), mix(noise(i, j + 1), noise(i + 1, j + 1), a), b);
};
const fractal = (x: number, y: number) =>
  value(x, y) * 0.56 + value(x * 2.1 + 7, y * 2.1) * 0.28 + value(x * 4.3, y * 4.3 + 3) * 0.16;

/** Contour levels, shallow to deep. Everything below the first level is land. */
export const LEVELS = [0.02, 0.2, 0.4, 0.62, 0.88, 1.16, 1.46] as const;
/** One slate tone per plate: land first, then each deeper sheet. */
export const TONES = ['#647d8c', '#577181', '#4a6475', '#405a6b', '#375060', '#2f4756', '#273d4b', '#20343f'] as const;

export type DepthAt = (x: number, z: number) => number;

/** Builds the depth field for a set of product counts. `tall` brings the far shore closer, for phones. */
export function createDepth(counts: AreaCounts, tall = false): DepthAt {
  const basins = COVE_AREAS.map(area => {
    const count = counts[area.slug] ?? 0;
    const spread = 1.15 + 0.44 * sqrt(count);
    return {x: area.x, z: area.z, height: count ? 0.35 + count * 0.085 : 0.16, scale: 2 * spread * spread};
  });
  return (x, z) => {
    const n = fractal(x * 0.26 + 20, z * 0.26 + 29) - 0.5;
    const px = x + n * 2, pz = z + (fractal(x * 0.26 + 60, z * 0.26 + 20) - 0.5) * 2;
    let depth = 0;
    for (const b of basins) depth += b.height * exp(-((px - b.x) ** 2 + (pz - b.z) ** 2) / b.scale);
    const shore = smooth(-12.2, -6.4, px + sin(pz * 0.33 + 0.6) * 1.1)
      * smooth(25, 15, px + sin(pz * 0.4) * 1.5)
      * (tall ? smooth(-12.4, -8.6, pz + sin(px * 0.4) * 0.5) : smooth(-21, -12, pz + sin(px * 0.4) * 1.4))
      * smooth(22, 13, pz + cos(px * 0.35) * 1.6);
    return shore * (depth + 0.42) + n * 0.34 - 0.2;
  };
}

/** A tidy spiral around the middle of an area, so any number of products fits without overlapping. */
export function floatPosition(area: {x: number; z: number}, index: number) {
  const q = 0.6 * sqrt(index + 0.45), t = index * 2.39996 + area.x * 2;
  return {x: area.x + cos(t) * q * 1.12, z: area.z + sin(t) * q};
}

/** Spare moorings for open trials whose product is not placed in an area. */
const MOORINGS = [{x: 3.1, z: -1.7}, {x: -2.6, z: 4.1}, {x: 2.5, z: 4.5}, {x: -3.1, z: -2.6}, {x: 2.1, z: -6.9}] as const;
export const mooring = (index: number) => MOORINGS[index % MOORINGS.length];

export const areaBySlug = (slug: string | undefined) =>
  slug === ADRIFT.slug ? ADRIFT : COVE_AREAS.find(area => area.slug === slug);

/** The drawing size of the flat chart, and how chart units land on it. */
export const SHEET = {width: 1100, height: 800, scale: 36, x: 1.1, z: 0.4} as const;
export const toSheet = (x: number, z: number) => ({
  x: (x - SHEET.x) * SHEET.scale + SHEET.width / 2,
  y: (z - SHEET.z) * SHEET.scale + SHEET.height / 2,
});

export {hypot as distance};
