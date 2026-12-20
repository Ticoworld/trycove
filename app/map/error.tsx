'use client';

import {RecoveryScene} from '../components/recovery-scene';

export default function ProblemMapError({retry}: {error: Error & {digest?: string}; retry: () => void}) {
  return <RecoveryScene kind="error" title="The chart didn’t open." message="We could not get the latest records. Try again in a moment, or look through the product list." primaryLabel="Try again" onRetry={retry} secondaryHref="/projects" secondaryLabel="Browse projects"/>;
}
