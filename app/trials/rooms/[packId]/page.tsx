import {TrailBar} from '../../../components/trail-bar';
import {cache} from 'react';
import {notFound} from 'next/navigation';
import {listPublishedTrials,readPublicTrialPack} from '../../../../lib/trials/trial-packs';
import {siblingLabel} from '../../../../lib/trials/trial-label';
import {ReportListing} from '../../../components/report-listing';
import {requestOriginLabel,type GuidedTrialDefinition} from '../../../../lib/trials/room-definitions';
import {GuidedTrialStart} from './start-client';
import {trialLogos} from '../../trial-media';
import {TrialMark} from '../../trial-visual';
import {db} from '../../../../lib/db';
import {projects,opportunities} from '../../../../lib/schema';
import {and,eq,exists} from 'drizzle-orm';
import {publicPageMetadata} from '../../../metadata';
import {LeadLine} from '../../../components/lead-line';
import {TrialReadiness} from './readiness';
import {trialAdmissionsPaused} from '../../../../lib/trials/admissions';
import {trialEntry} from '../../../../lib/trials/trial-entry';
import {fundedEnrollmentCode,fundedParticipant,fundedRoom} from '../../../../lib/trials/funded-admission';
import {authenticatedUser} from '../../../../lib/authorization';
import {recoverableWalletProfile} from '../../../../lib/trials/recoverable-wallet-profile';
import styles from './room.module.css';

export const dynamic='force-dynamic';
/**
 * An open trial comes from the saved list. Anything else, paused or closed, is read live. Either way Start checks again,
 * live and under a lock, so a trial that was just paused can't be started from a page that hasn't caught up.
 */
const readRoom=cache(async(packId:string)=>{
  const open=(await listPublishedTrials()).find(room=>room.id===packId);
  if(open)return {state:'published',definition:open};
  const room=await readPublicTrialPack(packId);
  return room&&{state:room.pack.state,definition:room.definition};
});

async function canStart(definition:GuidedTrialDefinition){
  const opportunityId=definition.problemMap?.opportunityId;
  const [product]=await db.select({id:projects.id}).from(projects).where(and(
    eq(projects.id,definition.product.id),
    opportunityId ? exists(db.select({id:opportunities.id}).from(opportunities).where(eq(opportunities.id,opportunityId))) : undefined,
  )).limit(1);
  return Boolean(product);
}

export async function generateMetadata({params}:{params:Promise<{packId:string}>}){
  const {packId}=await params;
  const room=await readRoom(packId);
  if(!room||room.state!=='published')return {title:'Guided application trial',robots:{index:false,follow:false}};
  return publicPageMetadata(`${room.definition.application.name} guided trial`,room.definition.description||`Explore the guided trial for ${room.definition.product.name} on Trycove.`,`/trials/rooms/${encodeURIComponent(packId)}`);
}

export default async function GuidedTrialPage({params}:{params:Promise<{packId:string}>}) {
  const room=await readRoom((await params).packId);
  if(!room)notFound();
  const {state,definition}=room;
  const admissionsPaused=trialAdmissionsPaused();
  const [logos,available,rooms]=await Promise.all([
    trialLogos([definition.product.id]).catch(() => new Map<string,string>()),
    admissionsPaused || state!=='published' ? false : canStart(definition),
    listPublishedTrials(),
  ]);
  const {product: app, application, tasks, readiness, request, prerequisites, safety} = definition;
  const funded=fundedRoom(definition.id);
  const recoverable=funded?recoverableWalletProfile(definition):null;
  const entry=trialEntry(definition);
  const publicEntry=funded&&entry==='open';
  const restricted=entry==='sign-in'||entry==='invited';
  const hasCode=!publicEntry&&!recoverable&&(restricted||definition.id===process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK);
  const participant=restricted ? await (recoverable?authenticatedUser():fundedParticipant()) : null;
  const canEnroll=available&&entry!=='closed'&&
    (!restricted||Boolean(participant))&&(!hasCode||Boolean(fundedEnrollmentCode(definition.id)));
  const label = siblingLabel(definition, rooms);
  return <><TrailBar href="/trials">all trials</TrailBar><div className="bleed">
    <section className={styles.top}>
      <div className={styles.say}>
        <div className={styles.who}><TrialMark name={app.name} logo={logos.get(app.id)}/><span>{label && <><b>{label}</b><br/></>}{application.network}</span></div>
        <h1>Try {app.name}</h1>
        <p>{definition.description}</p>
        {state !== 'published' && <p className={styles.closed} role="status">{state === 'paused' ? 'Paused for now.' : 'Closed to new testers.'}</p>}
        {restricted&&!participant&&available ? <>
          <p className={styles.closed}>{entry==='sign-in'?'This trial lends you a funded wallet, so it needs an account.':'This trial is by invitation. Use the account you were invited with.'}</p>
          <a className="button" href="/account">Sign in</a></> :
          !canEnroll && <p className={styles.closed} role="status">This can’t be started right now.</p>}
        <GuidedTrialStart publicEntry={publicEntry} applicationName={application.name} previewProtected={hasCode} packId={definition.id} enrollmentOpen={state === 'published' && canEnroll && readiness?.availability !== 'unavailable'}/>
      </div>
      <div className={styles.line}><h2>{tasks.length} {tasks.length === 1 ? 'step' : 'steps'}</h2><LeadLine label="Steps in this trial" marks={tasks.map(task => ({id: task.id, label: task.title}))}/></div>
    </section>

    <div className={styles.know}>
      {(readiness || !!prerequisites?.length) && <section>
        <h2>Have this ready</h2>
        {!!prerequisites?.length && <ul>{prerequisites.map((item, index) => <li key={index}>{item}</li>)}</ul>}
        {readiness && <TrialReadiness readiness={readiness} preparedWallet={definition.preparedResource?.walletOnly}/>}
      </section>}
      <section id="safety">
        <h2>Stay safe</h2>
        <ul>{safety.map((item, index) => <li key={index}>{item}</li>)}{!safety.some(item => /notes|feedback/i.test(item) && /key/i.test(item)) && <li>Keep keys, passkeys, addresses and signatures out of your notes.</li>}</ul>
      </section>
    </div>
    <div className={styles.more}>
      <details><summary>{request ? 'Who asked for this' : 'About this version'}</summary>
        {request && <><p>{request.text}</p><p>{requestOriginLabel(request)}</p></>}
        <p>{application.name}, {application.version}</p>
      </details>
      <div className="bar">
        <a className="quiet" href={application.url} target="_blank" rel="noreferrer">See the app</a>
        {request?.sourceUrl && <a className="quiet" href={request.sourceUrl} target="_blank" rel="noreferrer">See the request</a>}
        {state === 'published' && available && <ReportListing projectId={app.id} trialId={definition.id}/>}
      </div>
    </div>
  </div></>;
}
