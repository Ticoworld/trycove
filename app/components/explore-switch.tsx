import Link from 'next/link';

/** The map and the list are the same products, seen two ways. */
export function ExploreSwitch({view}: {view: 'map' | 'list'}) {
  return <nav className="tabs" aria-label="View as"><Link href="/map" aria-current={view === 'map' ? 'page' : undefined}>Map</Link><Link href="/projects" aria-current={view === 'list' ? 'page' : undefined}>List</Link></nav>;
}
