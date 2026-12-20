import {RecoveryScene} from './components/recovery-scene';

export default function NotFound() {
  return <RecoveryScene kind="missing" title="Nothing down here." message="There is no page at this address. It may have moved, or the link may be incomplete." primaryLabel="Go home" primaryHref="/" secondaryHref="/projects" secondaryLabel="Browse projects"/>;
}
