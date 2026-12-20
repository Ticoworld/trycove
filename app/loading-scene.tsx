import styles from './loading-scene.module.css';

/** A buoy riding the swell with its line down, and plain words for what is on its way. */
export function LoadingScene({label = 'Loading the page'}: {label?: string}) {
  return <section className={`${styles.wait} bleed`} role="status" aria-live="polite">
    <div className={styles.float} aria-hidden="true"><span className="trial-mark is-blank"><span/></span></div>
    <div className={styles.water}><i aria-hidden="true"/><p>{label}…</p></div>
  </section>;
}
