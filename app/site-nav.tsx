'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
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

  return (
    <nav
      className={`${styles.nav} ${variant === 'home' ? styles.homeNav : ''}`}
      aria-label="Main navigation"
    >
      <Link className={`${styles.brand} brand`} href="/" aria-label="Trycove home">
        trycove<span aria-hidden="true">●</span>
      </Link>
      <div className={styles.links}>
        {links.map(([href, label]) => (
          <Link
            href={href}
            key={href}
            aria-current={path === href || path.startsWith(`${href}/`) ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </div>
      <details className={styles.menu}>
        <summary aria-label="Open navigation menu">Menu <span aria-hidden="true">☰</span></summary>
        <div className={styles.menuLinks}>
          {links.map(([href, label]) => (
            <Link
              href={href}
              key={href}
              aria-current={path === href || path.startsWith(`${href}/`) ? 'page' : undefined}
            >
              {label}
            </Link>
          ))}
        </div>
      </details>
    </nav>
  );
}
