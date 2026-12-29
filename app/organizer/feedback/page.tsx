import Link from 'next/link';
import {redirect} from 'next/navigation';
import {and,desc,eq,isNull} from 'drizzle-orm';
import {db} from '../../../lib/db';
import {reportTasks} from '../../../lib/feedback-report';
import {hasOrganizerSession} from '../../../lib/organizer-auth';
import {handoffReports,projects} from '../../../lib/schema';
import {CopyLinkButton} from '../../trials/copy-link-button';

export const dynamic='force-dynamic';
export const metadata={title:'Feedback',robots:{index:false,follow:false}};

/** Everything testers have sent, newest first. Answers they have not sent are never shown here. */
export default async function OrganizerFeedbackPage(){
 if(!await hasOrganizerSession())redirect('/organizer?return=/organizer/feedback');
 const reports=await db.select({id:handoffReports.id,token:handoffReports.shareToken,createdAt:handoffReports.createdAt,content:handoffReports.content,product:projects.name})
  .from(handoffReports).innerJoin(projects,eq(projects.id,handoffReports.projectId))
  .where(and(eq(handoffReports.kind,'feedback'),isNull(handoffReports.revokedAt))).orderBy(desc(handoffReports.createdAt)).limit(200);
 return <>
  <section className="work-top"><h1>Feedback</h1><p>What testers sent, newest first.</p></section>
  {reports.length?<div className="stack">{reports.map(report=><article className="report" key={report.id}>
   <header><div><h2>{report.product}</h2><p>{report.createdAt.toLocaleString('en-GB',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})} UTC</p></div>
    <div className="bar"><Link className="button secondary" href={`/share/${report.token}`}>Open</Link><CopyLinkButton href={`/share/${report.token}`} label="Copy link"/></div></header>
   <ol>{reportTasks(report.content).tasks.filter(task=>task.outcome!=='Not recorded').map((task,index)=><li key={index} data-ok={task.outcome==='It worked'||undefined}>
    <strong>{task.task}</strong><span>{task.outcome}</span>
    {task.note&&<p>“{task.note}”</p>}
    {task.failureEvidence&&<p><strong>What they saw</strong> {task.failureEvidence}</p>}
   </li>)}</ol>
  </article>)}</div>:<div className="idle"><p>Nobody has sent feedback yet.</p><Link className="button" href="/organizer/trial-packs">Get a trial link</Link></div>}
 </>;
}
