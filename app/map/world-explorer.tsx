'use client';

import {ExploreSwitch} from '../components/explore-switch';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {CSSProperties, KeyboardEvent, PointerEvent, ReactNode} from 'react';
import {ADRIFT, areaBySlug, COVE_AREAS, floatPosition, mooring, SHEET, toSheet} from '../../lib/chart/cove';
import type {ClassificationEvidence} from '../../lib/problem-map';

export type Domain = {slug: string; title: string; summary: string};
export type Product = {
  id: string; name: string; description: string; sourceUrl: string; revision: string; historical?: boolean;
  memberships: {slug: string; evidence: ClassificationEvidence[]}[];
};
export type OpenTrial = {id: string; productId: string; name: string};
type Props = {domains: Domain[]; products: Product[]; trials?: OpenTrial[]; children?: ReactNode};

/** A steady empty list, so leaving `trials` out does not look like a change on every render. */
const NO_TRIALS: OpenTrial[] = [];

/** What part of the sheet is in view: the middle, in sheet units, and how far in. */
type View = {x: number; y: number; zoom: number};
const HOME: View = {x: 470, y: 345, zoom: 0.87};
const NEAREST = 7, FURTHEST = 0.87;
/** How far the drawing reaches past the sheet, so its edge never comes into view. */
const DRAWN = {left: -230, right: 1370, top: -220, bottom: 1020};
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** `spill` is how much taller the window is than the sheet it looks at, which is more than 1 on a phone. */
const settle = ({x, y, zoom}: View, spill: number): View => {
  const z = clamp(zoom, FURTHEST, NEAREST), w = SHEET.width / 2 / z, h = SHEET.height / 2 / z * spill;
  return {x: clamp(x, Math.max(60, DRAWN.left + w), Math.min(1060, DRAWN.right - w)), y: clamp(y, Math.max(30, DRAWN.top + h), Math.min(780, DRAWN.bottom - h)), zoom: z};
};

/** Words people search for that mean an area rather than a product. */
const TECHNOLOGY_AREAS: Record<string, string> = {fiber: 'payments-checkout', dex: 'trading-markets', wallets: 'accounts-identity', 'rgb++': 'digital-assets'};

const plural = (count: number) => `${count} ${count === 1 ? 'product' : 'products'}`;

function safeSource(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null;
  } catch {
    return null;
  }
}

function reasonLabel(reason: ClassificationEvidence) {
  switch (reason.kind) {
    case 'directory-category': return `Directory category claim: ${reason.label}`;
    case 'source-intent': return `Structured source scope: ${reason.label}`;
    case 'source-claim': return `Source claim: ${reason.label}`;
    default: return `Recorded capability: ${reason.label}`;
  }
}

export function MapExplorer({domains, products, trials = NO_TRIALS, children}: Props) {
  const stage = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null);
  const spill = () => Math.max(1, (stage.current?.parentElement?.clientHeight ?? 1) / (stage.current?.clientHeight || 1));
  const [visibleResults, setVisibleResults] = useState(5);
  const [region, setRegion] = useState('');
  const [project, setProject] = useState('');
  const locationSearch = useSearchParams()?.toString() ?? '';
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>(HOME);
  const [dragging, setDragging] = useState(false);

  const known = region === ADRIFT.slug || domains.some(domain => domain.slug === region);
  const selected = known ? region : '';
  const current = domains.find(domain => domain.slug === selected);
  const members = useCallback((slug: string) => products.filter(product => slug === ADRIFT.slug
    ? product.memberships.length === 0
    : product.memberships.some(membership => membership.slug === slug)), [products]);
  const regionProducts = useMemo(() => selected ? members(selected) : [], [members, selected]);
  const chosen = regionProducts.find(product => product.id === project);
  /** Open trials whose product has no area are moored inside the cove, as on the homepage, not left out at sea. */
  const spares = useMemo(() => trials.map(trial => trial.productId)
    .filter((id, index, all) => all.indexOf(id) === index && !products.some(product => product.id === id && product.memberships.length > 0)), [products, trials]);
  const unplaced = useMemo(() => members(ADRIFT.slug).filter(product => !spares.includes(product.id)), [members, spares]);

  /** Every product sits at each area it is recorded in. */
  const floats = useMemo(() => [...COVE_AREAS, ADRIFT].flatMap(area => members(area.slug).filter(product => area.slug !== ADRIFT.slug || !spares.includes(product.id)).map((product, index) => {
    const spot = floatPosition(area, index), at = toSheet(spot.x, spot.z);
    return {key: `${area.slug}/${product.id}`, area: area.slug as string, product, x: at.x, y: at.y, trial: trials.find(trial => trial.productId === product.id)};
  })), [members, spares, trials]);
  /** Their lights link straight to the trial. */
  const moored = useMemo(() => trials
    .filter((trial, index) => spares.includes(trial.productId) && trials.findIndex(other => other.productId === trial.productId) === index)
    .map(trial => {
      const spot = mooring(spares.indexOf(trial.productId));
      return {...trial, ...toSheet(spot.x, spot.z)};
    }), [spares, trials]);

  const focusOn = useCallback((slug: string, productId = '') => {
    const area = areaBySlug(slug);
    if (!area) {
      setView(HOME);
      return;
    }
    const float = productId ? floats.find(item => item.area === slug && item.product.id === productId) : undefined;
    const middle = float ?? toSheet(area.x, area.z), width = stage.current?.parentElement?.clientWidth ?? 1100, narrow = width < 800;
    const radius = 0.6 * Math.sqrt(Math.max(2, members(slug).length)) * SHEET.scale + 46;
    const zoom = (float ? 5 : clamp((narrow ? 190 : 350) / radius, 2, 4.6)) * spill();
    // Leave room for the panel: it sits on the right of a wide screen and along the bottom of a narrow one.
    setView(settle({x: middle.x + (narrow ? 0 : 150 / zoom), y: middle.y + (narrow ? 120 / zoom : -20 / zoom), zoom}, spill()));
  }, [floats, members]);

  useEffect(() => {
    const sync = () => {
      const params = new URLSearchParams(window.location.search), slug = params.get('region') ?? '', id = params.get('project') ?? '';
      setRegion(slug);
      setProject(id);
      setQuery('');
      focusOn(slug, id);
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
    // A link to this same page changes only the address, so follow it.
  }, [focusOn, locationSearch]);

  useEffect(() => {
    panel.current?.scrollTo({top: 0});
  }, [region, project]);

  const go = (nextRegion: string, nextProject = '') => {
    const params = new URLSearchParams();
    if (nextRegion) params.set('region', nextRegion);
    if (nextProject) params.set('project', nextProject);
    window.history.pushState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}`);
    setRegion(nextRegion);
    setProject(nextProject);
    setQuery('');
    focusOn(nextRegion, nextProject);
  };
  const close = () => {
    go('');
    document.getElementById('world-search')?.focus({preventScroll: true});
  };

  const needle = query.trim().toLocaleLowerCase(), categoryNeedle = needle === 'wallets' ? 'wallet' : needle;
  const inCategory = (product: Product, slug?: string) => product.memberships.some(membership => (!slug || membership.slug === slug)
    && membership.evidence.some(item => item.kind === 'directory-category' && item.label.toLocaleLowerCase() === categoryNeedle));
  const matches = needle ? products.filter(product => `${product.name} ${product.description}`.toLocaleLowerCase().includes(needle) || inCategory(product)) : [];
  const matchingAreas = needle ? domains.filter(domain =>
    `${domain.title} ${areaBySlug(domain.slug)?.name ?? ''}`.toLocaleLowerCase().includes(needle) || TECHNOLOGY_AREAS[needle] === domain.slug) : [];
  const found = new Set(matches.map(product => product.id));
  const openProduct = (product: Product) => go(
    product.memberships.find(membership => inCategory(product, membership.slug))?.slug ?? product.memberships[0]?.slug ?? ADRIFT.slug, product.id);

  /* ---- Moving the chart by hand: drag, pinch, wheel, or the buttons. ---- */
  const fingers = useRef(new Map<number, {x: number; y: number}>()), moved = useRef(false);
  const unit = () => (stage.current?.clientWidth ?? SHEET.width) / SHEET.width;
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (!fingers.current.size) moved.current = false;
    fingers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const before = fingers.current.get(event.pointerId);
    if (!before) return;
    const now = {x: event.clientX, y: event.clientY}, others = [...fingers.current].filter(([id]) => id !== event.pointerId).map(([, at]) => at);
    if (!moved.current && Math.hypot(now.x - before.x, now.y - before.y) < 5) return;
    if (!moved.current) {
      moved.current = true;
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    fingers.current.set(event.pointerId, now);
    const other = others[0], grow = other ? Math.hypot(now.x - other.x, now.y - other.y) / (Math.hypot(before.x - other.x, before.y - other.y) || 1) : 1;
    setView(old => settle({
      x: old.x - (now.x - before.x) / (other ? 2 : 1) / unit() / old.zoom, y: old.y - (now.y - before.y) / (other ? 2 : 1) / unit() / old.zoom, zoom: old.zoom * grow,
    }, spill()));
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    fingers.current.delete(event.pointerId);
    if (!fingers.current.size) setDragging(false);
  };
  const zoomBy = (amount: number) => setView(old => settle({...old, zoom: old.zoom * amount}, spill()));
  useEffect(() => {
    const element = stage.current?.parentElement;
    if (!element) return;
    const onWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      const box = stage.current!.getBoundingClientRect(), scale = box.width / SHEET.width;
      setView(old => {
        // Keep whatever is under the pointer under the pointer.
        const zoom = clamp(old.zoom * Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.0016)), FURTHEST, NEAREST);
        const dx = (event.clientX - box.left - box.width / 2) / scale, dy = (event.clientY - box.top - box.height / 2) / scale;
        return settle({x: old.x + dx / old.zoom - dx / zoom, y: old.y + dy / old.zoom - dy / zoom, zoom}, spill());
      });
    };
    element.addEventListener('wheel', onWheel, {passive: false});
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  /** Where a point of the sheet lands on the stage, as a share of the stage. Moves in step with the drawing. */
  const place = (x: number, y: number): CSSProperties => ({
    transform: `translate(${(((x - view.x) * view.zoom) / SHEET.width + 0.5) * 100}%, ${(((y - view.y) * view.zoom) / SHEET.height + 0.5) * 100}%)`,
  });
  const press = (action: () => void) => ({
    onClick: () => {if (!moved.current) action();},
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      action();
    },
  });
  const open = Boolean(needle || selected), closeUp = view.zoom > 1.9;

  return <div className="map-explorer" data-open={open} data-close={closeUp} onKeyDown={event => {
    if (event.key === 'Escape' && open) close();
  }}>
    <div className="map-toolbar">
      <label className="sr-only" htmlFor="world-search">Search products or areas</label>
      <input id="world-search" type="search" placeholder="Search" autoComplete="off" value={query} onChange={event => {
        setQuery(event.target.value);
        setVisibleResults(5);
        }}/>
      <ExploreSwitch view="map"/>
    </div>

    <section className="map-sea" data-dragging={dragging} aria-label="Chart of products by area"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}>
      <div className="map-stage" ref={stage}>
        <svg className="map-drawing" width="1100" height="800" viewBox="0 0 1100 800" aria-hidden="true">
          <g className="map-move" style={{transform: `translate(${SHEET.width / 2 - view.x * view.zoom}px, ${SHEET.height / 2 - view.y * view.zoom}px) scale(${view.zoom})`}}>
            {children ?? <rect width="1100" height="800" fill="#495a67"/>}
          </g>
        </svg>
        {floats.map(({key, area, product, x, y, trial}) => {
          const inFocus = selected === area, isChosen = inFocus && chosen?.id === product.id;
          return <div className="map-pin" key={key} style={place(x, y)}>
            <button type="button" className="map-float" tabIndex={inFocus ? 0 : -1} data-focus={inFocus} data-chosen={isChosen} data-faded={Boolean(needle && !found.has(product.id))}
              data-trial={Boolean(trial)} aria-hidden={!inFocus} {...press(() => go(area, product.id))}><i/><span>{product.name}</span></button>
          </div>;
        })}
        {moored.map(trial => <div className="map-pin" key={trial.id} style={place(trial.x, trial.y)}>
          <Link className="map-float" data-trial="true" data-focus="true" href={`/trials/rooms/${encodeURIComponent(trial.id)}`} aria-label={`${trial.name}, open trial`}
            onClick={event => {if (moved.current) event.preventDefault();}}><i/><span>{trial.name}</span></Link>
        </div>)}
        {domains.map(domain => {
          const area = areaBySlug(domain.slug);
          if (!area) return null;
          const count = members(domain.slug).length, at = toSheet(area.x, area.z - (count ? 0.6 * Math.sqrt(count) + 0.5 : 0));
          return <div className="map-pin" key={domain.slug} style={place(at.x, at.y)}>
            <button type="button" className={`map-area${selected === domain.slug ? ' mobile-current' : ''}`} data-empty={!count}
              aria-label={`${domain.title}, ${count} projects`} aria-pressed={selected === domain.slug} {...press(() => go(domain.slug))}>
              {area.name}{count > 0 && <span className="place-count">{count}</span>}
            </button>
          </div>;
        })}
        {unplaced.length > 0 && <div className="map-pin" style={place(toSheet(ADRIFT.x, ADRIFT.z - 1.3).x, toSheet(ADRIFT.x, ADRIFT.z - 1.3).y)}>
          <button type="button" className="map-area" data-empty="true" aria-label={`Projects without a map area, ${unplaced.length}`} {...press(() => go(ADRIFT.slug))}>{ADRIFT.name}<span className="place-count">{unplaced.length}</span></button>
        </div>}
      </div>
    </section>

    <div className="map-zoom" role="group" aria-label="Zoom">
      <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.5)} disabled={view.zoom >= NEAREST}>+</button>
      <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.5)} disabled={view.zoom <= FURTHEST}>−</button>
    </div>

    <aside ref={panel} id="map-inspector" className="map-panel paper" aria-label="Discover projects" hidden={!open}>
      <button type="button" className="map-close" aria-label="Close discovery panel" onClick={close}>×</button>
      {needle ? <div className="map-results" aria-live="polite">
        <h2 className="sr-only">Search results</h2>
        {TECHNOLOGY_AREAS[needle] && <p>Exact matches from the directory.</p>}
        <div className="map-list">
          {matchingAreas.map(domain => <button type="button" className="map-row" key={domain.slug} onClick={() => go(domain.slug)}>
            <strong>{domain.title}</strong><small>Area, {plural(members(domain.slug).length)}</small>
          </button>)}
          {matches.slice(0, visibleResults).map(product => <button type="button" className="map-row" key={product.id} onClick={() => openProduct(product)}>
            <strong>{product.name}</strong><small>{product.description}</small>
          </button>)}
        </div>
        {matches.length > visibleResults && <button type="button" className="quiet" onClick={() => setVisibleResults(count => count + 5)}>Show more ({matches.length - visibleResults} left)</button>}
        {!matches.length && !matchingAreas.length && <p>No matching projects or areas.</p>}
        <Link className="quiet" href={`/projects?q=${encodeURIComponent(query.trim())}`}>Search everything</Link>
      </div>

      : chosen ? <div className="map-results">
        <button type="button" className="back" onClick={() => go(selected)}>Back to {current?.title ?? 'Not placed yet'}</button>
        <h2>{chosen.name}</h2>
        <p>{chosen.description || 'No description is available in the project record.'}</p>
        <div className="bar">
          {trials.filter(trial => trial.productId === chosen.id).slice(0, 1).map(trial => <Link className="button" key={trial.id} href={`/trials/rooms/${encodeURIComponent(trial.id)}`}>Try it</Link>)}
          <Link className={trials.some(trial => trial.productId === chosen.id) ? 'button secondary' : 'button'} href={`/projects/${encodeURIComponent(chosen.id)}?region=${encodeURIComponent(selected)}`}>Open</Link>
        </div>
        <div className="map-why">
          <h3>Why it’s here</h3>
          {selected === ADRIFT.slug ? <p>No supported problem-group placement is recorded.</p> : <>
            <p>{reasonLabel(chosen.memberships.find(membership => membership.slug === selected)?.evidence[0] ?? {kind: 'source-claim', label: 'No placement reason available'})}</p>
            <details><summary>Source details</summary><ul>
              {(chosen.memberships.find(membership => membership.slug === selected)?.evidence ?? []).map((reason, index) => {
                const source = reason.sourceUrl ? safeSource(reason.sourceUrl) : null;
                return <li key={index}>{reasonLabel(reason)}{reason.verification ? ` · ${reason.verification}` : ''}
                  {reason.opportunityId && <> <Link href={`/opportunities/${encodeURIComponent(reason.opportunityId)}`}>Saved record</Link></>}
                  {source && <> <a href={source} target="_blank" rel="noreferrer">Source</a></>}</li>;
              })}
            </ul></details>
          </>}
          <p className="map-caveat">{chosen.historical ? 'From an older record' : 'From public records'}. We haven’t checked that it works.</p>
          {safeSource(chosen.sourceUrl) && <a className="quiet" href={safeSource(chosen.sourceUrl)!} target="_blank" rel="noreferrer">Source</a>}
        </div>
      </div>

      : selected ? <div className="map-results">
        <h2>{current?.title ?? ADRIFT.name}</h2>
        <p>{regionProducts.length ? plural(regionProducts.length) : 'Nothing found here yet.'}</p>
        <div className="map-list">{regionProducts.map(product => <button type="button" className="map-row" key={product.id} onClick={() => go(selected, product.id)}>
          <strong>{product.name}</strong><small>{product.description || 'Open project preview'}</small>
        </button>)}</div>
      </div>

      : null}
    </aside>
  </div>;
}
