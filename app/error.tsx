'use client';

import {RecoveryScene} from './components/recovery-scene';

export default function ErrorPage({retry}: {error: Error & {digest?: string}; retry: () => void}) {
  return <RecoveryScene kind="error" title="Couldn't load this page" message="Something interrupted this page. Try again, or return to Trycove." primaryLabel="Try again" onRetry={retry}/>;
}
