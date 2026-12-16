'use client';

import styles from './recovery-scene.module.css';

type RecoveryKind = 'missing' | 'error' | 'empty';

export function RecoveryScene({
  kind,
  title,
  message,
  primaryLabel,
  onRetry,
  primaryHref,
  secondaryHref = '/',
  secondaryLabel = 'Go home',
}: {
  kind: RecoveryKind;
  title: string;
  message: string;
  primaryLabel: string;
  onRetry?: () => void;
  primaryHref?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
}) {
  return (
    <section className={styles.scene} aria-labelledby="recovery-title" role={kind === 'error' ? 'alert' : undefined}>
      <div className={styles.panel}>
        <div className={styles.art}>
          <svg className={styles.illustration} viewBox="0 0 360 250" role="img" aria-labelledby="recovery-art-title">
            <title id="recovery-art-title">
              {kind === 'missing' ? 'A signpost beside a winding map' : kind === 'empty' ? 'An empty paper tray' : 'An application window being checked'}
            </title>
            <path d="M24 199c39-22 68-11 104-26s64-5 98-18 62-7 108-31v94H24z" fill="#e5c975"/>
            <path d="M23 191c40-22 69-11 105-26s64-5 98-18 62-7 108-31" fill="none" stroke="#29263b" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 9"/>
            {kind === 'missing' ? (
              <g stroke="#29263b" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
                <path d="M183 45v134" fill="none"/>
                <path d="M183 56h99l-13 28 13 28h-99z" fill="#fb907d"/>
                <path d="M183 105h-88l12 25-12 26h88z" fill="#f8cb61"/>
                <path d="M207 71h51M207 86h35M117 119h44M117 136h31" fill="none" strokeWidth="3"/>
                <path d="M164 178h39l14 25h-67z" fill="#b8d8c4"/>
                <path d="M36 75c19-17 43-20 60-9M44 88c13-8 27-8 37-3" fill="none" strokeWidth="3"/>
              </g>
            ) : kind === 'empty' ? (
              <g stroke="#29263b" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
                <path d="M94 75h171l-15 126H109z" fill="#fffaf0"/>
                <path d="M84 67h191v25H84z" fill="#f8cb61"/>
                <path d="M111 118h129M117 139h101" fill="none" strokeWidth="3"/>
                <path d="M152 158c10-13 26-13 36 0-10 13-26 13-36 0z" fill="#c5b9e6"/>
                <path d="M170 153v10" fill="none" strokeWidth="3"/>
                <path d="M61 101c10-11 21-11 31 0M277 119c10-11 21-11 31 0" fill="none" strokeWidth="3"/>
              </g>
            ) : (
              <g stroke="#29263b" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
                <path d="M72 48h216v143H72z" fill="#fffaf0"/>
                <path d="M72 48h216v27H72z" fill="#c5b9e6"/>
                <circle cx="91" cy="61" r="4" fill="#fb907d" stroke="none"/>
                <circle cx="106" cy="61" r="4" fill="#f8cb61" stroke="none"/>
                <path d="M97 98h82v69H97z" fill="#e7f0e5" strokeWidth="3"/>
                <path d="M111 112h54M111 126h44M111 140h49" fill="none" strokeWidth="3"/>
                <path d="M207 104h56v51h-56z" fill="#fb907d" strokeWidth="3"/>
                <path d="m218 117 12 13 21-24" fill="none" strokeWidth="4"/>
                <path d="m53 40 9-12 9 12m165 142 9 11 10-11" fill="none" strokeWidth="3"/>
              </g>
            )}
          </svg>
        </div>
        <div className={styles.copy}>
          <h1 id="recovery-title">{title}</h1>
          <p>{message}</p>
          <div className={styles.actions}>
            {onRetry ? (
              <button className={styles.primary} type="button" onClick={onRetry}>{primaryLabel}</button>
            ) : (
              <a className={styles.primary} href={primaryHref ?? '/'}>{primaryLabel}</a>
            )}
            <a className={styles.secondary} href={secondaryHref}>{secondaryLabel}</a>
          </div>
        </div>
      </div>
    </section>
  );
}
