'use client';

import {RecoveryScene} from './components/recovery-scene';

export default function GlobalError({retry}: {error: Error & {digest?: string}; retry: () => void}) {
  return <html lang="en"><body style={{margin: 0, background: '#f7f2e5', color: '#29263b', fontFamily: 'Arial, sans-serif'}}>
    <main><RecoveryScene kind="error" title="Couldn't load Trycove" message="Something interrupted the page. Try again, or return home." primaryLabel="Try again" onRetry={retry}/></main>
  </body></html>;
}
