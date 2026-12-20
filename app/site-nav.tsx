'use client';

import Link from 'next/link';
import {motion} from 'motion/react';
import {usePathname} from 'next/navigation';
import styles from './site-nav.module.css';

/** Three things to do here, and one door for the people who build. */
const PLACES = [
  {href: '/map', label: 'Explore apps', within: ['/map', '/projects'], icon: <><path d="M4 13c0-5 4-9 9-8s8 4 7 9-5 6-9 5-7-2-7-6Z"/><path d="M8.5 12.5c0-2.5 2-4 4-3.5s4 2 3.5 4.5-2.5 2.5-4.5 2.5-3-1-3-3.5Z"/></>},
  {href: '/trials', label: 'Try an app', within: ['/trials'], icon: <><path d="M7 3v18"/><path d="M7 5h12l-3.5 3.5L19 12H7"/></>},
  {href: '/opportunities', label: 'Help wanted', within: ['/opportunities', '/connections'], icon: <><circle cx="5.5" cy="8" r="3"/><circle cx="18.5" cy="8" r="3" strokeDasharray="2.2 2.2"/><path d="M8 10c2 6 6 6 8 0"/></>},
] as const;
const BUILDERS = {href: '/account', label: 'For builders', within: ['/account', '/builder'], icon: <><path d="M12 5v14M5 12h14"/></>} as const;

/** Pages where the chart runs behind the header. */
const overChart = (path: string) => path === '/' || path === '/map' || path === '/map/fixture';

export function SiteNav() {
  const path = usePathname();
  const current = (within: readonly string[]) => within.some(root => path === root || path.startsWith(`${root}/`)) ? 'page' as const : undefined;

  return <>
    <nav className={`${styles.nav} ${overChart(path) ? styles.over : ''}`} aria-label="Main navigation">
      <Link className={styles.brand} href="/" aria-label="Trycove home">trycove<i aria-hidden="true"/></Link>
      <div className={styles.links}>{PLACES.map(place => <Link key={place.href} href={place.href} aria-current={current(place.within)}>
        {current(place.within) && <motion.i className={styles.bead} layoutId="nav-bead" aria-hidden="true" transition={{type: 'spring', stiffness: 260, damping: 24}}/>}{place.label}
      </Link>)}</div>
      <Link className={styles.builders} href={BUILDERS.href} aria-current={current(BUILDERS.within)}>{BUILDERS.label}</Link>
    </nav>
    <nav className={styles.dock} aria-label="Main navigation">
      {[...PLACES, BUILDERS].map(place => <Link key={place.href} href={place.href} aria-current={current(place.within)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">{place.icon}</svg>{place === BUILDERS ? 'Builders' : place.label}
      </Link>)}
    </nav>
  </>;
}
