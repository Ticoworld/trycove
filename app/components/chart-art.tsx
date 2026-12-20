import {SHEET, TONES, type AreaCounts} from '../../lib/chart/cove';
import {sheetOutlines} from '../../lib/chart/sheet';

/** Each sheet's tone as it looks in the shadow of the cut above it. */
const SHADOWS = ['#43596a', '#384e5e', '#304655', '#293e4c', '#233643', '#1d2f3a', '#182831'] as const;

/**
 * The cove drawn as stacked sheets of slate: each deeper sheet sits inside a hole cut in the one above,
 * with the cut edge throwing a shadow. Rendered on the server, so the browser gets a finished drawing.
 */
export function ChartLayers({counts, id}: {counts: AreaCounts; id: string}) {
  return <g className="chart-layers" aria-hidden="true">
    <rect x="-500" y="-400" width="2100" height="1600" fill={TONES[0]}/>
    {sheetOutlines(counts).map((outline, index) => outline && <g key={index}>
      <clipPath id={`${id}-${index}`}><path d={outline} clipRule="evenodd"/></clipPath>
      <path d={outline} fillRule="evenodd" fill={SHADOWS[index]}/>
      <g clipPath={`url(#${id}-${index})`}><path d={outline} fillRule="evenodd" fill={TONES[index + 1]} transform="translate(4.5 6)"/></g>
      <path d={outline} fill="none" stroke="#fff" strokeWidth={index ? 0.8 : 2.4} strokeOpacity={index ? 0.24 : 1} vectorEffect="non-scaling-stroke"/>
    </g>)}
  </g>;
}

/** White paper at the top, slate at the bottom. */
const PAPER = ['#f5f7f7', '#e0e7eb', '#c5d2da', '#a6b8c3', '#869daa', '#688291', '#4c6777', '#36505f'] as const;

/** The same sheets cut from paper, one drawing each, for stacking with real space between them. Shallowest first. */
export function chartPlates({counts, x, y, size}: {counts: AreaCounts; x: number; y: number; size: number}) {
  const outlines = sheetOutlines(counts), land = 'M-900 -800H2100V1700H-900Z';
  return PAPER.map((tone, index) => <svg key={index} viewBox={`${x - size / 2} ${y - size / 2} ${size} ${size}`}>
    <path d={land + (outlines[index] ?? '')} fillRule="evenodd" fill={tone}/>
    {index > 0 && <><path d={outlines[index - 1]} fill="none" stroke="#14242e" strokeOpacity=".13" strokeWidth="22"/><path d={outlines[index - 1]} fill="none" stroke="#14242e" strokeOpacity=".16" strokeWidth="9"/></>}
    {outlines[index] && <path d={outlines[index]} fill="none" stroke="#fff" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>}
  </svg>);
}

/** A still window on to one spot of the chart. */
export function ChartView({counts, id, x, y, width, height, children, className}: {
  counts: AreaCounts; id: string; x: number; y: number; width: number; height: number; children?: React.ReactNode; className?: string;
}) {
  return <svg className={className} viewBox={`${x - width / 2} ${y - height / 2} ${width} ${height}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <ChartLayers counts={counts} id={id}/>{children}
  </svg>;
}

export const WHOLE_SHEET = {x: SHEET.width / 2, y: SHEET.height / 2, width: SHEET.width, height: SHEET.height} as const;
