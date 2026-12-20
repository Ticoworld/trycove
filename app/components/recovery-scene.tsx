'use client';

import styles from './recovery-scene.module.css';

type RecoveryKind = 'missing' | 'error' | 'empty';

/** What went wrong, and the way back. An error is a line that snapped; a missing page is a line with nothing on it. */
export function RecoveryScene({kind, title, message, primaryLabel, onRetry, primaryHref = '/', secondaryHref = '/', secondaryLabel = 'Go home'}: {
  kind: RecoveryKind; title: string; message: string; primaryLabel: string; onRetry?: () => void; primaryHref?: string; secondaryHref?: string; secondaryLabel?: string;
}) {
  return <section className={styles.scene} data-kind={kind} aria-labelledby="recovery-title" role={kind === 'error' ? 'alert' : undefined}>
    <svg className={styles.line} viewBox="0 0 200 420" aria-hidden="true">
      {kind === 'error'
        ? <><path d="M60 0V150c0 12-4 16-9 24M60 150c1 12 5 15 10 20" fill="none" stroke="#ff6b2c" strokeWidth="4" strokeLinecap="round"/>
          <g className={styles.lead}><path d="M112 262c-6-8 2-14-4-22M112 262v34" fill="none" stroke="#ff6b2c" strokeWidth="4" strokeLinecap="round"/><path d="M105 290h14l12 78-6 10h-26l-6-10z" fill="#ff6b2c"/><path d="M98 336h28l2 13H96z" fill="#fff"/></g></>
        : <g className={styles.swing}><path d="M60 0V300" stroke="#ff6b2c" strokeWidth="4"/><path d="M60 298c0 30-30 30-30 8" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round"/><path d="m22 312 8-12 9 11" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/></g>}
    </svg>
    <div className={styles.words}>
      <h1 id="recovery-title">{title}</h1>
      <p>{message}</p>
      <div className="bar">
        {onRetry ? <button className="button" type="button" onClick={onRetry}>{primaryLabel}</button> : <a className="button" href={primaryHref}>{primaryLabel}</a>}
        <a className="button secondary" href={secondaryHref}>{secondaryLabel}</a>
      </div>
    </div>
  </section>;
}
