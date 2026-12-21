import {RecoveryScene} from '../../components/recovery-scene';

export default function ProjectNotFound() {
  return <RecoveryScene kind="missing" title="Project not found" message="This project isn't available in the catalog." primaryLabel="Explore apps" primaryHref="/projects" secondaryHref="/map" secondaryLabel="See the map"/>;
}
