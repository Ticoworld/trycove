'use client';

import {RecoveryScene} from '../components/recovery-scene';

export default function ProblemMapError({retry}: {error: Error & {digest?: string}; retry: () => void}) {
  return <RecoveryScene kind="error" title="Couldn't load the map" message="The Problem Map could not get its latest records. Try again in a moment, or browse the project catalog." primaryLabel="Try again" onRetry={retry} secondaryHref="/projects" secondaryLabel="Browse projects"/>;
}
