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
import {trialEntry,type TrialEntry} from '../../lib/trials/trial-entry';
import styles from './trials.module.css';

export const dynamic = 'force-dynamic';
export const metadata = publicPageMetadata(
  'Guided application trials',
  'Choose a published CKB trial, check its requirements, and share what you notice while exploring the application.',
);

const ORDER:TrialEntry[]=['open','sign-in','invited','closed'];
const GATE:Partial<Record<TrialEntry,string>>={'sign-in':'Needs sign-in',invited:'By invitation',closed:'Not open right now'};

/** Every open trial hangs from the same waterline. The more steps it has, the deeper it goes. Ones anyone can start come first. */
export default async function TrialsPage() {
  const [rooms, scenarioAccess] = await Promise.all([listPublishedTrials(), scenarioPreviewAccess(), declarations(undefined, true)]);
  const logos = await trialLogos(rooms.map(room => room.product.id));
  const listed = rooms.map(room => ({room, entry: trialEntry(room)}))
    .sort((a, b) => ORDER.indexOf(a.entry) - ORDER.indexOf(b.entry) || a.room.tasks.length - b.room.tasks.length);
  const open = listed.filter(item => item.entry === 'open').length;

  return <div className={`${styles.page} bleed`}>
    <section className={styles.sky}>
      <h1>{rooms.length ? 'Pick a line and follow it down.' : 'No lines in the water.'}</h1>
      <p>{rooms.length ? open ? `You can start ${open} of these now. No account needed.` : 'None of these can be started without an account right now.' : 'Nothing is open right now.'}</p>
      {!rooms.length && <Link className="button" href="/projects">Look around</Link>}
      {scenarioAccess && <Link className="button secondary" href="/trials/scenarios">CKB scenario</Link>}
    </section>

    <section className={styles.water} aria-label="Open trials">
      {listed.map(({room, entry}) => {
        const href = `/trials/rooms/${encodeURIComponent(room.id)}`;
        const label = siblingLabel(room, rooms), steps = `${room.tasks.length} ${room.tasks.length === 1 ? 'step' : 'steps'}`;
        return <article className={styles.trial} key={room.id}>
          <TrialMark name={room.product.name} logo={logos.get(room.product.id)}/>
          <h2>{room.product.name}</h2>
          <p>{label && <><b>{label}</b>, </>}{steps}{room.preparedResource && ', wallet included'}</p>
          {GATE[entry] && <p className={styles.gate}>{GATE[entry]}</p>}
          <Link className={entry === 'open' ? 'button' : 'button secondary'} href={href} aria-label={`${entry === 'open' ? 'Try' : 'See'} ${label ? `${room.product.name}: ${label}` : room.application.name}`}>{entry === 'open' ? 'Try it' : 'See this trial'}</Link>
          <LeadLine label={`Steps for ${room.product.name}`} marks={room.tasks.map(task => ({id: task.id, label: task.title}))}/>
        </article>;
      })}
    </section>

    <div className={styles.below}>
      <BuilderDeclarations testingOnly/>
    </div>
  </div>;
}
