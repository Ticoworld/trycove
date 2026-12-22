import Link from 'next/link';
import styles from './site-footer.module.css';

/** The floor of the cove, with the few things that don't need a place in the main navigation. */
export function SiteFooter() {
  return <footer className={styles.footer} data-site-footer>
    <svg className={styles.ridges} viewBox="0 0 1440 170" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 34C120 8 230 62 372 44S610 4 742 34s210 52 340 24 220-40 358-8v120H0Z" fill="#283b48"/>
      <path d="M0 86c150-34 250 18 396 6s206-46 352-18 214 44 352 18 208-32 340-4v82H0Z" fill="#213542"/>
      <path d="M0 132c180-24 300 14 460 4s240-26 400-8 340 16 580-8v50H0Z" fill="#1b2d39"/>
    </svg>
    <nav className={styles.floor} aria-label="Footer">
      <Link href="/about">About</Link><Link href="/results">Trial reports</Link><Link href="/account">List your app</Link>
    </nav>
  </footer>;
}
