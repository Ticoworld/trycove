import {RecoveryScene} from '../../../components/recovery-scene';

export default function TrialNotFound() {
  return <RecoveryScene kind="missing" title="This trial is no longer available" message="It may have been withdrawn or its published details are no longer available." primaryLabel="View open trials" primaryHref="/trials" secondaryHref="/projects" secondaryLabel="Browse projects"/>;
}
