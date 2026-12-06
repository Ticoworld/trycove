import {RecoveryScene} from './components/recovery-scene';

export default function NotFound() {
  return <RecoveryScene kind="missing" title="Page not found" message="That page may have moved, or the address may be incomplete." primaryLabel="Go home" primaryHref="/" secondaryHref="/projects" secondaryLabel="Browse projects"/>;
}
