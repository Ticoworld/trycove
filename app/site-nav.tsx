'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import styles from './site-nav.module.css';

const links = [
  ['/map', 'Problem Map'],
  ['/projects', 'Projects'],
  ['/opportunities', 'Connections'],
  ['/trials', 'Guided trials'],
  ['/results', 'Results'],
  ['/about', 'About'],
  ['/account', 'For builders'],
] as const;

export function SiteNav({ variant = 'default' }: { variant?: 'default' | 'home' }) {
  const path = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (menu.current) menu.current.open = false; }, [path]);
  const navLinks = links.map(([href, label]) => (
    <Link href={href} key={href} onClick={() => { if (menu.current) menu.current.open = false; }} aria-current={path === href || path.startsWith(`${href}/`) ? 'page' : undefined}>
      {label}
    </Link>
  ));

  return (
    <nav
      className={`${styles.nav} ${variant === 'home' ? styles.homeNav : ''}`}
      aria-label="Main navigation"
    >
      <Link className={`${styles.brand} brand`} href="/" aria-label="Trycove home">
        trycove<span aria-hidden="true">●</span>
      </Link>
      <div className={styles.links}>
        {navLinks}
      </div>
      <details ref={menu} className={styles.menu} onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }
      }}>
        <summary>Menu <span aria-hidden="true">☰</span></summary>
        <div className={styles.menuLinks}>
          {navLinks}
        </div>
      </details>
    </nav>
  );
}
