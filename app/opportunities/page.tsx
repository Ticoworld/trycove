import {displayOpportunityText} from './display-text';
import Link from 'next/link';
import {desc,inArray} from 'drizzle-orm';
import {db} from '../../lib/db';
import {publicData} from '../../lib/public-cache';
import {trialEvidenceRecords,trialRuns} from '../../lib/schema';
import {relationshipProfiles} from './relationship-profiles';
import {RelationshipVisual} from './relationship-visual';
import styles from './connections.module.css';
import {listOpportunities,publicOpportunityIds} from '../../lib/opportunity-visibility';
import {publicConnectionCopies} from '../../lib/public-connections';
import {matchesReviewedCopy,reviewedCopyGroup} from '../../lib/connections-filter';
import {publicPageMetadata} from '../metadata';

export const dynamic='force-dynamic';
/** Below this many, reading them all is quicker than searching. */
const SEARCH_FROM=8;
export const metadata=publicPageMetadata(
 'Who could help who on CKB',
 'Explore documented needs, potential matches, and relationships with recorded trial evidence. A proposal does not establish compatibility or adoption.',
);
/** Everything the page shows, already cut down to what is public. Searching happens after this. */
const publicRequests=publicData('help-wanted',async()=>{
  const [allRows,publicCopies]=await Promise.all([listOpportunities(),publicConnectionCopies()]);
 const [publicIds,profiles]=await Promise.all([publicOpportunityIds(allRows),relationshipProfiles(allRows.flatMap(row=>[row.projectA,...row.projectB?[row.projectB]:[]]))]);const rows=allRows.filter(row=>publicIds.has(row.id));
 const eligible=rows.filter(row=>profiles.get(row.projectA)?.visible&&(!row.projectB||profiles.get(row.projectB)?.visible));
 const ids=eligible.map(row=>row.id);
 const [receipts,runs]=ids.length?await Promise.all([db.select({opportunityId:trialEvidenceRecords.opportunityId,result:trialEvidenceRecords.result}).from(trialEvidenceRecords).where(inArray(trialEvidenceRecords.opportunityId,ids)).orderBy(desc(trialEvidenceRecords.createdAt)),db.select({opportunityId:trialRuns.opportunityId,result:trialRuns.result}).from(trialRuns).where(inArray(trialRuns.opportunityId,ids)).orderBy(desc(trialRuns.observedAt))]):[[],[]];
 const evidence=new Map<string,string>();for(const row of [...receipts,...runs])if(row.opportunityId&&!evidence.has(row.opportunityId))evidence.set(row.opportunityId,row.result);
 const shownProfiles=new Map([...profiles].filter(([,profile])=>profile.visible));
 return {eligible,evidence,profiles:shownProfiles,publicCopies};
});
export default async function Page({searchParams}:{searchParams:Promise<{q?:string;type?:string}>}){
 const query=await searchParams;const {eligible,evidence,profiles,publicCopies}=await publicRequests();
 const groups=[{id:'needs',title:'Needs',items:eligible.filter(row=>!row.projectB)}, {id:'potential',title:'Ideas',items:eligible.filter(row=>row.projectB&&!evidence.has(row.id))}, {id:'tested',title:'Tried',items:eligible.filter(row=>row.projectB&&evidence.has(row.id))}];
 const needle=(typeof query.q==='string'?query.q:'').trim().slice(0,120);const selected=groups.some(group=>group.id===query.type)?query.type??'':'';
 const filtered=groups.filter(group=>!selected||group.id===selected).map(group=>({...group,items:group.items.filter(row=>`${row.problem} ${row.reasoning} ${profiles.get(row.projectA)?.name??''} ${row.projectB?profiles.get(row.projectB)?.name??'':''}`.toLocaleLowerCase().includes(needle.toLocaleLowerCase()))}));
 const filteredCopies=publicCopies.filter(copy=>matchesReviewedCopy(copy,needle,selected));
 const availableGroups=groups.filter(group=>group.items.length||publicCopies.some(copy=>reviewedCopyGroup(copy.public_kind)===group.id));
 const total=eligible.length+publicCopies.length;
 const shown=filtered.filter(group=>group.items.length);
 const search=(type:string)=>`/opportunities?${new URLSearchParams({...type?{type}:{},...needle?{q:needle}:{}})}`;
 return <>
  <section className={styles.top}>
   <h1>Who could help who?</h1>
   <p>Teams said what they’re missing. Here’s who might have it.</p>
   {(total>SEARCH_FROM||needle||selected)&&<div className={styles.find}>
    <form action="/opportunities"><label className="sr-only" htmlFor="connection-search">Search</label><input type="search" id="connection-search" name="q" defaultValue={needle} placeholder="Search"/>{selected&&<input type="hidden" name="type" value={selected}/>}</form>
    {availableGroups.length>1&&<nav className="tabs" aria-label="Show"><Link aria-current={!selected?'page':undefined} href={search('')}>All</Link>{availableGroups.map(group=><Link key={group.id} aria-current={selected===group.id?'page':undefined} href={search(group.id)}>{group.title}</Link>)}</nav>}
   </div>}
  </section>
  {!total?<section className={styles.none}><h2>Nobody has asked yet.</h2><Link className="button" href="/map">Look around</Link></section>
   :!shown.length&&!filteredCopies.length?<section className={styles.none}><h2>Nothing like that.</h2><Link className="button secondary" href="/opportunities">Show everything</Link></section>:null}
  <div className={styles.list}>
   {shown.flatMap(group=>group.items).map(row=>{
    const consumer=profiles.get(row.projectA)!,provider=row.projectB?profiles.get(row.projectB):undefined,result=evidence.get(row.id);
    return <Link className={styles.tie} key={row.id} href={`/opportunities/${encodeURIComponent(row.id)}`}><RelationshipVisual consumer={consumer} provider={provider} tested={Boolean(provider&&result)}>
     <h2>{displayOpportunityText(row.problem)}</h2>
     <b data-tried={Boolean(result)}>{result?`Trial recorded: ${result}`:row.kind==='user-testing'?'Wants testers':provider?'Just an idea so far':'Nobody yet'}</b>
     <span className="quiet">Read more</span>
    </RelationshipVisual></Link>;
   })}
   {filteredCopies.map(copy=><Link className={styles.found} key={copy.opportunity_id} href={`/connections/reviewed/${encodeURIComponent(copy.opportunity_id)}`}>
    <h2>{copy.public_title}</h2><p>{copy.public_summary}</p>
    <b>{copy.public_kind==='need'?'A need, read by an organizer':copy.public_kind==='proposal'?'An idea, read by an organizer':'Already working together, per the source'}</b>
    <span className="quiet">Read more</span>
   </Link>)}
  </div>
  <Link className={`quiet ${styles.study}`} href="/functional-discovery">How we look for matches</Link>
 </>;
}
