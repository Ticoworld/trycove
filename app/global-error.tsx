'use client';

import {RecoveryScene} from './components/recovery-scene';
import './globals.css';

export default function GlobalError({retry}: {error: Error & {digest?: string}; retry: () => void}) {
  return <html lang="en"><body>
    <main><RecoveryScene kind="error" title="The line snapped." message="Something broke before Trycove could load. Try again, or go back to the start." primaryLabel="Try again" onRetry={retry}/></main>
  </body></html>;
}
