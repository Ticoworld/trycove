import {contours} from 'd3-contour';
import {createDepth, LEVELS, toSheet, type AreaCounts} from './cove';

/** The part of the world the flat chart covers, in chart units. Wider than the sheet so it can be moved around. */
const AREA = {x: -21, z: -17, width: 45, height: 35, step: 0.4} as const;
const MIN_GAP = 0.42;

type Point = readonly [number, number];

function areaOf(ring: readonly Point[]) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(sum / 2);
}

/** Drops points that sit too close together, then rounds every corner through the midpoints. */
function ringPath(raw: readonly number[][]): string {
  const ring: Point[] = [];
  for (const [cx, cz] of raw) {
    const point: Point = [AREA.x + (cx - 0.5) * AREA.step, AREA.z + (cz - 0.5) * AREA.step];
    const last = ring.at(-1);
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > MIN_GAP) ring.push(point);
  }
  if (ring.length > 2 && Math.hypot(ring[0][0] - ring.at(-1)![0], ring[0][1] - ring.at(-1)![1]) < MIN_GAP) ring.pop();
  if (ring.length < 5 || areaOf(ring) < 0.12) return '';
  const at = ring.map(([x, z]) => toSheet(x, z));
  const n = (v: number) => String(Math.round(v * 10) / 10);
  const middle = (i: number) => {
    const a = at[i % at.length], b = at[(i + 1) % at.length];
    return `${n((a.x + b.x) / 2)} ${n((a.y + b.y) / 2)}`;
  };
  return `M${middle(0)}${at.map((_, i) => {
    const p = at[(i + 1) % at.length];
    return `Q${n(p.x)} ${n(p.y)} ${middle(i + 1)}`;
  }).join('')}Z`;
}

const cache = new Map<string, readonly string[]>();

/** One outline per depth, shallow to deep. Only redrawn when the number of products in an area changes. */
export function sheetOutlines(counts: AreaCounts): readonly string[] {
  const key = JSON.stringify(Object.entries(counts).sort());
  const known = cache.get(key);
  if (known) return known;
  const depth = createDepth(counts);
  const columns = Math.round(AREA.width / AREA.step), rows = Math.round(AREA.height / AREA.step);
  const values = new Array<number>(columns * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) values[j * columns + i] = depth(AREA.x + i * AREA.step, AREA.z + j * AREA.step);
  const outlines = contours().size([columns, rows]).thresholds([...LEVELS])(values)
    .map(level => level.coordinates.flatMap(polygon => polygon.map(ringPath)).join(''));
  if (cache.size > 8) cache.clear();
  cache.set(key, outlines);
  return outlines;
}
