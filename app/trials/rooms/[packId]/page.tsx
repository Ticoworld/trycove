import {displayOpportunityText} from '../../../opportunities/display-text';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {readTrialPack} from '../../../../lib/trials/trial-packs';
import {requestOriginLabel} from '../../../../lib/trials/room-definitions';
import {GuidedTrialStart} from './start-client';
import {trialLogos} from '../../trial-media';
import {TrialMark} from '../../trial-visual';
import {db} from '../../../../lib/db';
import {projects,opportunities} from '../../../../lib/schema';
import {eq} from 'drizzle-orm';
import './briefing.css';
import {publicPageMetadata} from '../../../metadata';

export const dynamic='force-dynamic';

export async function generateMetadata({params}:{params:Promise<{packId:string}>}){
  const room=await readTrialPack((await params).packId);
  if(!room||room.pack.state!=='published')return publicPageMetadata('Guided application trial','Review the details and requirements for a published guided application trial.');
  return publicPageMetadata(`Try ${room.definition.product.name}`,room.definition.description||`Explore the published guided trial for ${room.definition.product.name} on Trycove.`);
}

export default async function GuidedTrialPage({params}:{params:Promise<{packId:string}>}) {
  const room=await readTrialPack((await params).packId);
  if(!room)notFound();
  const {pack,definition}=room;
  const logos=await trialLogos([definition.product.id]);
  const [product,opportunity]=await Promise.all([
    db.select({id:projects.id}).from(projects).where(eq(projects.id,definition.product.id)).limit(1),
    definition.problemMap?.opportunityId?db.select({id:opportunities.id}).from(opportunities).where(eq(opportunities.id,definition.problemMap.opportunityId)).limit(1):Promise.resolve(null),
  ]);
  const available=product.length>0&&(opportunity===null||opportunity.length>0);
  const steps=definition.tasks.length;
  const needs=definition.prerequisites??[];
  const closedNote=pack.state!=='published'?(pack.state==='paused'?'New testers are paused for now.':'This trial isn’t open right now.'):!available?'This trial can’t start right now.':'';
  return <div className="tb">
    <Link className="tb-back" href="/trials">← Guided trials</Link>
    <div className="tb-layout">
      <div className="tb-main">
        <div className="tb-identity"><TrialMark name={definition.product.name} logo={logos.get(definition.product.id)}/>
          <span>{definition.application.network} · {steps} {steps===1?'step':'steps'}</span></div>
        <h1>{definition.title ?? `Try ${definition.product.name}`}</h1>
        <p className="tb-lead">{definition.description}</p>
        {definition.request&&<p className="tb-why"><span>Why this trial exists</span>{displayOpportunityText(definition.request.text)}
          <small>{requestOriginLabel(definition.request)}{definition.request.sourceUrl&&<> · <a href={definition.request.sourceUrl} target="_blank" rel="noreferrer">Source</a></>}</small></p>}

        <section className="tb-before" aria-labelledby="tb-before">
          <h2 id="tb-before">Before you start</h2>
          {needs.length>0&&<div><h3>Have ready</h3><ul className="tb-checks">{needs.map((item,index)=><li key={index}>{item}</li>)}</ul></div>}
          <div className="tb-safe"><h3>Stay safe</h3><ul>{definition.safety.map((item,index)=><li key={index}>{item}</li>)}</ul></div>
        </section>

        {closedNote&&<p className="tb-closed" role="status">{closedNote}</p>}
        <GuidedTrialStart packId={definition.id} enrollmentOpen={pack.state==='published'&&available}/>
      </div>
      <aside className="tb-plan" aria-labelledby="tb-plan"><h2 id="tb-plan">What you’ll do</h2>
        <ol>{definition.tasks.map((task,index)=><li key={task.id}><span aria-hidden="true">{index+1}</span>{task.title}</li>)}</ol>
        <a className="tb-peek" href={definition.application.url} target="_blank" rel="noreferrer">Look at {definition.application.name} first ↗</a>
      </aside>
    </div>
  </div>;
}
