import Link from 'next/link';
import {notFound} from 'next/navigation';
import {readPublicTrialPack} from '../../../../lib/trials/trial-packs';
import {ReportListing} from '../../../components/report-listing';
import {requestOriginLabel} from '../../../../lib/trials/room-definitions';
import {GuidedTrialStart} from './start-client';
import {trialLogos} from '../../trial-media';
import {TrialMark} from '../../trial-visual';
import {db} from '../../../../lib/db';
import {projects,opportunities} from '../../../../lib/schema';
import {eq} from 'drizzle-orm';
import {publicPageMetadata} from '../../../metadata';
import {TrialReadiness} from './readiness';

export const dynamic='force-dynamic';

export async function generateMetadata({params}:{params:Promise<{packId:string}>}){
  const {packId}=await params;
  const room=await readPublicTrialPack(packId);
  if(!room||room.pack.state!=='published')return {title:'Guided application trial',robots:{index:false,follow:false}};
  return publicPageMetadata(`${room.definition.application.name} guided trial`,room.definition.description||`Explore the guided trial for ${room.definition.product.name} on Trycove.`,`/trials/rooms/${encodeURIComponent(packId)}`);
}

export default async function GuidedTrialPage({params}:{params:Promise<{packId:string}>}) {
  const room=await readPublicTrialPack((await params).packId);
  if(!room)notFound();
  const {pack,definition}=room;
  const logos=await trialLogos([definition.product.id]);
  const [product,opportunity]=await Promise.all([
    db.select({id:projects.id}).from(projects).where(eq(projects.id,definition.product.id)).limit(1),
    definition.problemMap?.opportunityId?db.select({id:opportunities.id}).from(opportunities).where(eq(opportunities.id,definition.problemMap.opportunityId)).limit(1):Promise.resolve(null),
  ]);
  const available=product.length>0&&(opportunity===null||opportunity.length>0);
  return <div className="studio studio-entry">
    <div className="studio-top"><Link className="studio-wordmark" href="/">trycove<span>●</span></Link><Link href="/trials">All trials</Link></div>
    <div className="invitation"><div className="invitation-copy">
      <div className="product-identity"><TrialMark name={definition.product.name} logo={logos.get(definition.product.id)}/>
        <span className="trial-network">{definition.application.network} · {definition.tasks.length} {definition.tasks.length===1?'step':'steps'}</span></div>
      <h1>Try {definition.product.name}</h1><p>{definition.description}</p>
      <p className="trial-application-summary"><strong>{definition.application.name}</strong> · <a href={definition.application.url} target="_blank" rel="noreferrer">Open the app ↗</a> · {definition.application.version}</p>
      {definition.readiness&&<TrialReadiness readiness={definition.readiness}/>}
      {definition.request&&<section className="trial-public-request"><h2>Why this trial exists</h2>
        <p>{definition.request.text}</p><p className="trial-origin-note">{requestOriginLabel(definition.request)}</p>
        {definition.request.sourceUrl&&<p><a href={definition.request.sourceUrl} target="_blank" rel="noreferrer">View the public source ↗</a></p>}
      </section>}
      <div className="invitation-mobile-journey"><h2>Testing steps</h2><ol>{definition.tasks.map((task,index)=><li key={task.id}><span>{index+1}.</span> {task.title}</li>)}</ol></div>
      {definition.prerequisites?.length?<><h2>What testers need</h2><ul>{definition.prerequisites.map((item,index)=><li key={index}>{item}</li>)}</ul></>:null}
      <h2>Safety instructions</h2><ul>{definition.safety.map((item,index)=><li key={index}>{item}</li>)}</ul>
      {pack.state!=='published'&&<p className="trial-enrollment-note" role="status">{pack.state==='paused'?'New tester sign-ups are paused.':'This trial is not accepting new testers right now.'}</p>}
      {!available&&<p className="trial-enrollment-note" role="status">A required product or source record is unavailable, so Trycove cannot start a session right now.</p>}
      <GuidedTrialStart packId={definition.id} enrollmentOpen={pack.state==='published'&&available&&definition.readiness?.availability!=='unavailable'}/>
      {pack.state==='published'&&available&&<ReportListing projectId={definition.product.id} trialId={definition.id}/>}
    </div><aside className="invitation-path"><h2>Testing steps</h2><ol>{definition.tasks.map((task,index)=><li key={task.id}><span>{index+1}</span><strong>{task.title}</strong></li>)}</ol></aside></div>
  </div>;
}
