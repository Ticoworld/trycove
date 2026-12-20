import {TrailBar} from '../../components/trail-bar';
import {WorkspaceDialog} from '../../workspace-dialog';
import Link from 'next/link';
import {redirect} from 'next/navigation';
import {db} from '../../../lib/db';
import {connectionOperations,opportunities,projects} from '../../../lib/schema';
import {hasOrganizerSession} from '../../../lib/organizer-auth';
import {createOpportunity,registerProjectReference} from './actions';
import {sql} from 'drizzle-orm';
import {needsConnectionAttention} from '../../../lib/connections-filter';

export const dynamic='force-dynamic';
export default async function Connections({searchParams}:{searchParams:Promise<{view?:string;reference?:string}>}) {
 if(!await hasOrganizerSession()) redirect('/organizer?return=%2Forganizer%2Fconnections');
 const ready=await db.execute<{name:string|null}>(sql`select to_regclass('public.connection_operations')::text as name`);
 if(!ready.rows[0]?.name)return <div className="work-top"><h1>Connections</h1><p>Database migration 0021 is required before this workspace can be used.</p></div>;
 const [rows,states,products,query]=await Promise.all([db.select().from(opportunities),db.select().from(connectionOperations),db.select({id:projects.id,name:projects.name}).from(projects),searchParams]);
 const stateById=new Map(states.map(state=>[state.opportunityId,state]));
 const today=new Date().toISOString().slice(0,10);
 const shown=query.view==='attention'?rows.filter(row=>needsConnectionAttention(row.status,stateById.get(row.id))):rows;
 const referenceMessage=query.reference==='duplicate'?'A project with this name, source, website or repository already exists. Review and select the existing project.':query.reference==='created'?'Private project reference registered. Select it when creating an opportunity.':null;
 const attention=query.view==='attention';
 return <><TrailBar href="/organizer">Organizer</TrailBar><div>
 <div className="work-top"><h1>Connections</h1>
  <div className="bar">
 <WorkspaceDialog label="Register a project reference"><form action={registerProjectReference} className="stack"><p>References are private and do not enter the public catalog.</p><label>Project name <input name="name" required maxLength={200}/></label><label>Source-backed description <textarea name="description" required maxLength={2000}/></label><label>Source URL <input type="url" name="sourceUrl" required/></label><label>Source revision <input name="revision" required maxLength={200}/></label><label>Website (optional) <input type="url" name="website"/></label><label>Repository URL (optional) <input type="url" name="repository"/></label><button className="button">Register private reference</button></form></WorkspaceDialog>
 <WorkspaceDialog label="Create a source-backed opportunity"><form action={createOpportunity} className="stack"><label>Project <select name="projectA" required>{products.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label><label>Second project (optional) <select name="projectB"><option value="">None</option>{products.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label><label>Need or connection <textarea name="problem" required maxLength={2000}/></label><label>Context <textarea name="reasoning" required maxLength={2000}/></label><label>Source claim <textarea name="claim" required maxLength={2000}/></label><label>Public HTTPS source <input type="url" name="sourceUrl" required/></label><label>Source revision (optional) <input name="revision"/></label><button className="button">Create private candidate</button></form></WorkspaceDialog>
  </div>
 </div>
 {referenceMessage&&<p className="message" role={query.reference==='duplicate'?'alert':'status'}>{referenceMessage}</p>}
 <nav className="tabs bar" aria-label="Filter connections"><Link aria-current={attention?undefined:'page'} href="/organizer/connections">All</Link><Link aria-current={attention?'page':undefined} href="/organizer/connections?view=attention">Needs attention</Link></nav>
 <div className="work-area">{shown.map(row=>{const state=stateById.get(row.id),overdue=state?.dueDate&&state.dueDate<today&&state.progress!=='done';return <article className="item" key={row.id}>
  <div><h3>{row.problem.replace(/^\s*-\s*/, '').replaceAll('**','')}</h3><p>{row.status}, {state?.publication??'existing'}, {state?.progress??'open'}{overdue&&<strong> and overdue</strong>}</p>{state?.nextAction&&<p>Next: {state.nextAction}</p>}</div>
  <Link className="button secondary" href={`/organizer/connections/${encodeURIComponent(row.id)}`}>Review</Link>
 </article>})}{!shown.length&&<p className="idle">Nothing here right now.</p>}</div>
 </div></>;
}
