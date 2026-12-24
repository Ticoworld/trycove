import Link from 'next/link';
import {scenarioPreviewAccess} from '../../lib/trials/scenario-preview-access';
import {declarations} from '../../lib/declarations';
import {siblingLabel} from '../../lib/trials/trial-label';
import {listPublishedTrials} from '../../lib/trials/trial-packs';
import {BuilderDeclarations} from '../components/builder-declarations';
import {LeadLine} from '../components/lead-line';
import {publicPageMetadata} from '../metadata';
import {trialLogos} from './trial-media';
import {TrialMark} from './trial-visual';
import {preparedKhieRooms} from '../../lib/trials/funded-admission';
import styles from './trials.module.css';

export const dynamic = 'force-dynamic';
export const metadata = publicPageMetadata(
  'Guided application trials',
  'Choose a published CKB trial, check its requirements, and share what you notice while exploring the application.',
);

/** Every open trial hangs from the same waterline. The more steps it has, the deeper it goes. */
export default async function TrialsPage() {
  const [rooms, scenarioAccess] = await Promise.all([listPublishedTrials(), scenarioPreviewAccess(), declarations(undefined, true)]);
  const logos = await trialLogos(rooms.map(room => room.product.id));
  const deepestLast = [...rooms].sort((a, b) => a.tasks.length - b.tasks.length);
  const prepared=rooms.find(room=>preparedKhieRooms().includes(room.id)&&room.readiness?.availability!=='unavailable');

  return <div className={`${styles.page} bleed`}>
    <section className={styles.sky}>
      <h1>{rooms.length ? 'Pick a line and follow it down.' : 'No lines in the water.'}</h1>
      <p>{rooms.length ? 'Browse real apps and guided trials. Funded trials are by invitation.' : 'Nothing is open right now.'}</p>
      {prepared&&<Link className="button" href={`/trials/rooms/${encodeURIComponent(prepared.id)}`}>Try an app with a prepared wallet</Link>}
      {!rooms.length && <Link className="button" href="/projects">Look around</Link>}
      {scenarioAccess && <Link className="button secondary" href="/trials/scenarios">CKB scenario</Link>}
    </section>

    <section className={styles.water} aria-label="Open trials">
      {deepestLast.map(room => {
        const href = `/trials/rooms/${encodeURIComponent(room.id)}`;
        const label = siblingLabel(room, rooms), steps = `${room.tasks.length} ${room.tasks.length === 1 ? 'step' : 'steps'}`;
        return <article className={styles.trial} key={room.id}>
          <TrialMark name={room.product.name} logo={logos.get(room.product.id)}/>
          <h2>{room.product.name}</h2>
          <p>{label && <><b>{label}</b>, </>}{steps}</p>
          <Link className="button" href={href} aria-label={`Try ${label ? `${room.product.name}: ${label}` : room.application.name}`}>Try it</Link>
          <LeadLine label={`Steps for ${room.product.name}`} marks={room.tasks.map(task => ({id: task.id, label: task.title}))}/>
        </article>;
      })}
    </section>

    <div className={styles.below}>
      <BuilderDeclarations testingOnly/>
    </div>
  </div>;
}
