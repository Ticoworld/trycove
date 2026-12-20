'use client';

import {RecoveryScene} from './components/recovery-scene';

export default function ErrorPage({retry}: {error: Error & {digest?: string}; retry: () => void}) {
  return <RecoveryScene kind="error" title="The line snapped." message="Something went wrong while this page was loading. Trying again usually works." primaryLabel="Try again" onRetry={retry}/>;
}
