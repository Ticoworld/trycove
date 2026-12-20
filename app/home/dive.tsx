'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useEffect, useRef, useState} from 'react';
import type {AreaCounts} from '../../lib/chart/cove';
import type {DiveArea, DiveTrial} from './dive-scene';

type Trial = DiveTrial & {description: string};
type Props = {counts: AreaCounts; areas: DiveArea[]; trials: Trial[]; steps: number; poster: React.ReactNode; children: React.ReactNode};

/**
 * The words are plain page content and the flat chart is a server-drawn picture, so the page works before,
 * and without, the 3D. The scene is fetched afterwards and fades in over the picture.
 */
export function Dive({counts, areas, trials, steps, poster, children}: Props) {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), labels = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'flat'>('loading');
  const [visiting, setVisiting] = useState<string | null>(null);
  const trial = trials.find(item => item.id === visiting);
  const data = useRef({counts, areas, trials, steps});

  useEffect(() => {
    let stop: (() => void) | null = null, cancelled = false;
    void import('./dive-scene').then(({startDive}) => {
      if (cancelled || !root.current || !canvas.current || !labels.current) return;
      stop = startDive({
        ...data.current, root: root.current, canvas: canvas.current, labels: labels.current,
        onTrial: next => setVisiting(next?.id ?? null),
        onProduct: id => router.push(`/projects/${encodeURIComponent(id)}`),
        onReady: () => setState('ready'),
      });
      if (!stop) setState('flat');
    }).catch(() => {
      if (!cancelled) setState('flat');
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [router]);

  return <div className="dive bleed" ref={root} data-state={state}>
    <div className="dive-poster">{poster}</div>
    <canvas ref={canvas} className="dive-sea" aria-hidden="true"/>
    {children}
    <div className="dive-labels" ref={labels}>
      {areas.filter(area => area.count > 0).map(area => <Link key={area.slug} data-area={area.slug} className="dive-area" href={`/map?region=${area.slug}`}
        aria-label={`${area.name}, ${area.count} ${area.count === 1 ? 'product' : 'products'}`}>{area.name}</Link>)}
      {trials.map(item => <button type="button" key={item.id} data-trial={item.id} className="dive-light">{item.name}<small>{item.note}</small></button>)}
      <span data-tag className="dive-tag" aria-hidden="true"/>
    </div>
    <aside className="dive-slip paper" aria-live="polite" hidden={!trial}>
      {trial && <>
        <button type="button" aria-label="Close" className="dive-slip-close" onClick={() => setVisiting(null)}>×</button>
        <h2>{trial.name}</h2>
        <p>{trial.description}</p>
        <Link className="button" href={`/trials/rooms/${encodeURIComponent(trial.id)}`}>Try it</Link>
      </>}
    </aside>
  </div>;
}
