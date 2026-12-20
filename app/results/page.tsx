import Link from 'next/link';
import {and,asc,desc,eq,inArray,isNull,or} from 'drizzle-orm';
import {db} from '../../lib/db';
import {feedbackListingConsents,followUps,handoffReports,projects,trialEvidenceRecords,trialRuns} from '../../lib/schema';
import {FollowUpRecorder} from '../components/follow-up-recorder';
import {hasOrganizerSession} from '../../lib/organizer-auth';
import {listOpportunities,publicOpportunityIds} from '../../lib/opportunity-visibility';
import {ResultsTabs} from './results-tabs';
import {trialLogos} from '../trials/trial-media';
import {TrialMark} from '../trials/trial-visual';
import {relationshipProfiles} from '../opportunities/relationship-profiles';
import {RelationshipVisual} from '../opportunities/relationship-visual';
import {publicPageMetadata} from '../metadata';
import styles from './results.module.css';
export const dynamic='force-dynamic';
export const metadata=publicPageMetadata(
 'Shared reports and results',
 'Review tester-approved feedback, follow-up, and controlled technical execution evidence as separate records.',
);
type Obj=Record<string,unknown>;const obj=(x:unknown):Obj=>x&&typeof x==='object'&&!Array.isArray(x)?x as Obj:{};const str=(x:unknown)=>typeof x==='string'?x:'';
function content(raw:string){try{return obj(JSON.parse(raw))}catch{return {}}}
export default async function ResultsPage({searchParams}:{searchParams:Promise<{view?:string}>}){
 const query=await searchParams;const initialView=query.view==='connections'||query.view==='technical'?query.view:'feedback';
 const [organizer,opps]=await Promise.all([hasOrganizerSession(),listOpportunities()]);
 const publicIds=await publicOpportunityIds(opps);
 const [receipts,runs,projectRows,reports,listed]=await Promise.all([
  db.select().from(trialEvidenceRecords).where(organizer?undefined:or(isNull(trialEvidenceRecords.opportunityId),inArray(trialEvidenceRecords.opportunityId,[...publicIds]))).orderBy(desc(trialEvidenceRecords.createdAt)).limit(100),db.select().from(trialRuns).where(organizer?undefined:inArray(trialRuns.opportunityId,[...publicIds])).orderBy(desc(trialRuns.observedAt)).limit(100),db.select({id:projects.id,name:projects.name}).from(projects),
  db.select().from(handoffReports).where(eq(handoffReports.kind,'connection')).orderBy(desc(handoffReports.createdAt)),db.select({report:handoffReports}).from(handoffReports).innerJoin(feedbackListingConsents,eq(handoffReports.id,feedbackListingConsents.reportId)).where(isNull(handoffReports.revokedAt)).orderBy(desc(handoffReports.createdAt)),
 ]);
 const feedback=listed.map(row=>row.report),connections=reports.filter(r=>!r.revokedAt);const reportIds=[...feedback,...connections].map(r=>r.id);
 const events=reportIds.length?await db.select().from(followUps).where(and(inArray(followUps.handoffReportId,reportIds),organizer?undefined:eq(followUps.publicNote,true))).orderBy(asc(followUps.createdAt),asc(followUps.id)):[];
 const eventView=(id:string)=>events.filter(e=>e.handoffReportId===id&&(organizer||e.publicNote)).map(e=>({id:e.id,kind:e.kind,note:e.note,sourceUrl:e.sourceUrl,publicNote:e.publicNote,createdAt:e.createdAt.toISOString()}));
 const opportunityById=new Map(opps.map(x=>[x.id,x])),projectName=new Map(projectRows.map(x=>[x.id,x.name]));
 const [logos,profiles]=await Promise.all([trialLogos(feedback.map(r=>r.projectId)),relationshipProfiles(connections.flatMap(r=>{const opportunity=r.opportunityId?opportunityById.get(r.opportunityId):undefined;return opportunity?[opportunity.projectA,...opportunity.projectB?[opportunity.projectB]:[]]:[]}))]);
 const day=(date:Date)=><time dateTime={date.toISOString()}>{date.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})}</time>;
 const trialExists=(id:string)=>receipts.some(item=>item.opportunityId===id)||runs.some(item=>item.opportunityId===id);
 const feedbackView=feedback.length?<div className={styles.log}>{feedback.map(r=>{
  const c=content(r.content),tasks=Array.isArray(c.tasks)?c.tasks.map(obj):[],blockers=Array.isArray(c.blockers)?c.blockers.length:0;
  return <article className={styles.entry} key={r.id}>{day(r.createdAt)}<div>
   <div className={styles.who}><TrialMark name={projectName.get(r.projectId)??'Product'} logo={logos.get(r.projectId)}/><h3>{str(c.title)||'Product testing feedback'}</h3></div>
   {tasks.filter(t=>str(t.note)).slice(0,2).map((t,i)=><blockquote key={i}>{str(t.note)}</blockquote>)}
   <p>{blockers?`${blockers} ${blockers===1?'thing':'things'} got in the way.`:'Nothing got in the way.'}</p>
   <div className="bar"><a className="button secondary" href={`/share/${r.shareToken}`}>Read the report</a>{r.opportunityId&&<Link className="quiet" href={`/opportunities/${encodeURIComponent(r.opportunityId)}`}>Why it was tested</Link>}</div>
   <div className={styles.follow}><FollowUpRecorder reportId={r.id} kind="feedback" events={eventView(r.id)} authorized={organizer}/></div>
  </div></article>;
 })}</div>:null;
 const connectionsView=connections.length?<div className={styles.log}>{connections.map(r=>{
  const c=content(r.content),opportunity=r.opportunityId?opportunityById.get(r.opportunityId):undefined,consumer=opportunity?profiles.get(opportunity.projectA):undefined,provider=opportunity?.projectB?profiles.get(opportunity.projectB):undefined;
  return <article className={styles.entry} key={r.id}>{day(r.createdAt)}<div>
   <h3>{str(c.title)||'Connection Brief'}</h3>
   {consumer?.visible&&provider?.visible&&<RelationshipVisual consumer={consumer} provider={provider} tested={Boolean(opportunity&&trialExists(opportunity.id))}/>}
   <p>A proposal, not proof that they work together.</p>
   <div className="bar"><a className="button secondary" href={`/share/${r.shareToken}`}>Read the brief</a>{r.opportunityId&&<Link className="quiet" href={`/opportunities/${encodeURIComponent(r.opportunityId)}`}>See the connection</Link>}</div>
   <div className={styles.follow}><FollowUpRecorder reportId={r.id} kind="connection" events={eventView(r.id)} authorized={organizer}/></div>
  </div></article>;
 })}</div>:null;
 const technicalView=receipts.length||runs.length?<><p className={styles.about}>Run by machine, not by people. Each one only proves what its record says.</p><div className={styles.log}>
  {receipts.map(record=>{const opportunity=record.opportunityId?opportunityById.get(record.opportunityId):undefined;return <article className={styles.entry} key={record.id}>{day(record.createdAt)}<div>
   <h3>{opportunity?[projectName.get(opportunity.projectA),opportunity.projectB?projectName.get(opportunity.projectB):null].filter(Boolean).join(' and '):'Technical run'}</h3>
   <p>{record.mode.replaceAll('-',' ')}. Result: {record.result}. Evidence level {record.evidenceLevel}.</p><Link className="button secondary" href={`/trials/${encodeURIComponent(record.id)}`}>Open the receipt</Link></div></article>})}
  {runs.map(run=><article className={styles.entry} key={run.id}>{day(run.observedAt)}<div><h3>Recorded trial: {run.result}</h3><p>{run.details}</p><Link className="button secondary" href={`/opportunities/${encodeURIComponent(run.opportunityId)}?view=follow-up`}>Open the record</Link></div></article>)}
 </div></>:null;
 const sections=[{view:'feedback' as const,label:'Testers',content:feedbackView},{view:'connections' as const,label:'Introductions',content:connectionsView},{view:'technical' as const,label:'Technical runs',content:technicalView}].filter(section=>section.content);
 return <><section className={styles.top}><h1>What people found</h1></section>{sections.length?<ResultsTabs sections={sections} initialView={initialView}/>:<div className={`${styles.log} ${styles.blank}`}><p>Nobody has shared a report yet.</p><Link className="button" href="/trials">Be the first</Link></div>}</>;
}
