import {TrailBar} from '../../components/trail-bar';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {scenarioPreviewAccess} from '../../../lib/trials/scenario-preview-access';
import {ScenarioRoom} from './scenario-room';
import styles from './scenario.module.css';

export const dynamic = 'force-dynamic';
export const metadata = {title: 'CKB capacity handoff', robots: {index: false, follow: false}};

export default async function ScenarioPage() {
  if (!await scenarioPreviewAccess()) notFound();
  return <><TrailBar href="/trials">all trials</TrailBar><div className={styles.shell}>
    
    <header>
      <p className={styles.context}>Private CKB devnet</p>
      <h1>Try a CKB scenario</h1>
      <p>Replay a 61 CKB payment from a prepared delegate wallet. Use the Fiber workspace, when available, to send a 1 CKB invoice payment between isolated peers.</p>
    </header>
    <ScenarioRoom/>
  </div></>;
}
