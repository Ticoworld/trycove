import {BuilderDeclarations} from '../components/builder-declarations';
import Link from 'next/link';
import {listPublishedTrials} from '../../lib/trials/trial-packs';
import {requestOriginLabel} from '../../lib/trials/room-definitions';
import {trialLogos} from './trial-media';
import {TrialMark} from './trial-visual';
import {publicPageMetadata} from '../metadata';

export const dynamic='force-dynamic';
export const metadata=publicPageMetadata(
 'Guided application trials',
 'Choose a published CKB trial, check its requirements, and share what you notice while exploring the application.',
);

export default async function TrialsPage() {
  const rooms=await listPublishedTrials();
  const logos=await trialLogos(rooms.map(room=>room.product.id));
  return <div className="trial-catalog"><section className="trial-catalog-intro"><h1>Apps you can test</h1>
    <p>Choose an open trial, check what you need and follow the tasks in the app. Sharing feedback is optional; outcomes are self-reported.</p>
    <svg viewBox="0 0 300 130" aria-hidden="true"><path d="M12 90Q55 18 105 72T205 54T290 36" fill="none" stroke="#29263b" strokeWidth="3" strokeDasharray="5 9" strokeLinecap="round"/><circle cx="105" cy="72" r="9" fill="#f8cb61" stroke="#29263b" strokeWidth="3"/><circle cx="205" cy="54" r="9" fill="#fb907d" stroke="#29263b" strokeWidth="3"/></svg>
  </section>
  {rooms.length?<div className="trial-ticket-list">{rooms.map(room=><article className="trial-ticket" key={room.id}>
    <div className="trial-ticket-main"><TrialMark name={room.product.name} logo={logos.get(room.product.id)}/><div>
      <h2>{room.product.name}</h2><p>{room.description}</p>
      <p className="trial-ticket-meta">{room.tasks.length} {room.tasks.length===1?'step':'steps'} · {room.application.network}</p>
      {room.prerequisites?.length?<p className="trial-ticket-requirements"><strong>What testers need:</strong> {room.prerequisites.join(' · ')}</p>:null}
      {room.request&&<p className="trial-ticket-note">{requestOriginLabel(room.request)}</p>}
      {!room.request&&room.problemMap&&<p className="trial-ticket-note">Public source request. Product team participation has not been confirmed.</p>}
    </div></div>
    <div className="trial-ticket-stub"><Link className="trial-organic" href={`/trials/rooms/${encodeURIComponent(room.id)}`}
      aria-label={`View trial for ${room.application.name}`}>View trial</Link></div>
  </article>)}</div>:<div className="trial-catalog-empty"><h2>No trials are open right now.</h2>
    <p>Explore products while new testing opportunities are prepared.</p><Link className="trial-organic" href="/projects">Explore products</Link>
  </div>}
  <BuilderDeclarations testingOnly/><p className="trial-catalog-results">Looking for controlled execution records? <Link href="/results?view=technical">Explore technical executions in Results</Link></p>
  </div>;
}
