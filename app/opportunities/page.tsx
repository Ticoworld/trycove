import {displayOpportunityText} from './display-text';
import Link from 'next/link';
import {desc,inArray} from 'drizzle-orm';
import {Fraunces,Geist} from 'next/font/google';
import {db} from '../../lib/db';
import {opportunities,trialEvidenceRecords,trialRuns} from '../../lib/schema';
import {relationshipProfiles} from './relationship-profiles';
import {RelationshipVisual} from './relationship-visual';
import './connections.css';
import {publicOpportunityIds} from '../../lib/opportunity-visibility';
import {publicConnectionCopies} from '../../lib/public-connections';
import {matchesReviewedCopy,reviewedCopyGroup} from '../../lib/connections-filter';
import {publicPageMetadata} from '../metadata';

const display=Fraunces({subsets:['latin'],style:['normal','italic'],variable:'--connection-display',display:'swap'});
const ui=Geist({subsets:['latin'],variable:'--connection-ui',display:'swap'});
export const dynamic='force-dynamic';
export const metadata=publicPageMetadata(
 'CKB project connections',
 'Explore documented needs, potential matches, and relationships with recorded trial evidence. A proposal does not establish compatibility or adoption.',
);
export default async function Page({searchParams}:{searchParams:Promise<{q?:string;type?:string}>}){
 const query=await searchParams;const allRows=await db.select().from(opportunities);const publicIds=await publicOpportunityIds(allRows);const rows=allRows.filter(row=>publicIds.has(row.id));const publicCopies=await publicConnectionCopies();
 const profiles=await relationshipProfiles(rows.flatMap(row=>[row.projectA,...row.projectB?[row.projectB]:[]]));
 const eligible=rows.filter(row=>profiles.get(row.projectA)?.visible&&(!row.projectB||profiles.get(row.projectB)?.visible));
 const ids=eligible.map(row=>row.id);
 const [receipts,runs]=ids.length?await Promise.all([db.select({opportunityId:trialEvidenceRecords.opportunityId,result:trialEvidenceRecords.result}).from(trialEvidenceRecords).where(inArray(trialEvidenceRecords.opportunityId,ids)).orderBy(desc(trialEvidenceRecords.createdAt)),db.select({opportunityId:trialRuns.opportunityId,result:trialRuns.result}).from(trialRuns).where(inArray(trialRuns.opportunityId,ids)).orderBy(desc(trialRuns.observedAt))]):[[],[]];
 const evidence=new Map<string,string>();for(const row of [...receipts,...runs])if(row.opportunityId&&!evidence.has(row.opportunityId))evidence.set(row.opportunityId,row.result);
 const groups=[{id:'needs',title:'Needs and requests',description:'Saved requests; source details and current status may vary.',items:eligible.filter(row=>!row.projectB)}, {id:'potential',title:'Potential connections',description:'Ideas for complementary work. A proposed match is not a completed integration.',items:eligible.filter(row=>row.projectB&&!evidence.has(row.id))}, {id:'tested',title:'Relationships with trial records',description:'Recorded results describe a specific trial; independent reproduction, compatibility and adoption require separate evidence.',items:eligible.filter(row=>row.projectB&&evidence.has(row.id))}];
 const needle=(typeof query.q==='string'?query.q:'').trim().slice(0,120);const selected=groups.some(group=>group.id===query.type)?query.type??'':'';
 const filtered=groups.filter(group=>!selected||group.id===selected).map(group=>({...group,items:group.items.filter(row=>`${row.problem} ${row.reasoning} ${profiles.get(row.projectA)?.name??''} ${row.projectB?profiles.get(row.projectB)?.name??'':''}`.toLocaleLowerCase().includes(needle.toLocaleLowerCase()))}));
 const filteredCopies=publicCopies.filter(copy=>matchesReviewedCopy(copy,needle,selected));
 const availableGroups=groups.filter(group=>group.items.length||publicCopies.some(copy=>reviewedCopyGroup(copy.public_kind)===group.id));
 return <div className={`connections ${display.variable} ${ui.variable}`}><header className="connections-heading"><div><h1>Connections</h1><p>Discover needs and explore where CKB projects might help each other.</p></div><span className="connections-count">{eligible.length+publicCopies.length} opportunities on the board</span></header>
 {eligible.length+publicCopies.length>0&&<form className="connections-search" action="/opportunities"><label className="sr-only" htmlFor="connection-search">Search opportunities</label><input type="search" id="connection-search" name="q" defaultValue={needle} placeholder="Search projects or needs"/>{selected&&<input type="hidden" name="type" value={selected}/>}<button className="connection-button" type="submit">Search</button></form>}
 {availableGroups.length>1&&<nav className="connection-filters" aria-label="Filter opportunities"><Link aria-current={!selected?'page':undefined} href={`/opportunities${needle?`?q=${encodeURIComponent(needle)}`:''}`}>All</Link>{availableGroups.map(group=><Link key={group.id} aria-current={selected===group.id?'page':undefined} href={`/opportunities?${new URLSearchParams({type:group.id,...needle?{q:needle}:{}})}`}>{group.title}</Link>)}</nav>}
 {filteredCopies.length>0&&<section className="connection-group"><div className="connection-group-heading"><h2>Organizer-reviewed opportunities</h2><p>Source-backed opportunities; compatibility and participation remain unconfirmed.</p></div><div className="connection-list">{filteredCopies.map(copy=><article className="connection-row connection-row--copy-only" key={copy.opportunity_id}><div className="connection-row-copy"><span className="connection-state">{copy.public_kind==='need'?'Documented need':copy.public_kind==='proposal'?'Proposed connection':'Evidenced existing relationship'}</span><h3>{copy.public_title}</h3><p>{copy.public_summary}</p><Link className="connection-text-link" href={`/connections/reviewed/${encodeURIComponent(copy.opportunity_id)}`}>Explore opportunity</Link></div></article>)}</div></section>}
 {!eligible.length&&!publicCopies.length?<div className="connections-empty"><svg viewBox="0 0 220 150" aria-hidden="true"><path d="M24 34h172v94H24z" fill="#fffaf0" stroke="#29263b" strokeWidth="4"/><path d="M44 56h51v44H44zM123 56h51v44h-51z" fill="#f8cb61" stroke="#29263b" strokeWidth="3"/><path d="M97 78h23" fill="none" stroke="#8d7773" strokeWidth="3" strokeDasharray="3 6"/><circle cx="110" cy="78" r="6" fill="#fffaf0" stroke="#29263b" strokeWidth="2"/><path d="M50 69h31m-31 9h22m58-9h31m-31 9h22" stroke="#29263b" strokeWidth="3" strokeLinecap="round"/></svg><div><h2>The board is open</h2><p>No opportunities are available here yet. Explore the products and their documented source information in the meantime.</p><Link className="connection-button" href="/projects">Explore projects</Link></div></div>:filtered.every(group=>!group.items.length)&&!filteredCopies.length?<div className="connections-no-results"><h2>No matching opportunities</h2><p>Try another search or view the full board.</p><Link className="connection-text-link" href="/opportunities">View all opportunities</Link></div>:filtered.filter(group=>group.items.length).map(group=><section className="connection-group" key={group.id}><div className="connection-group-heading"><h2>{group.title}</h2><p>{group.description}</p></div><div className="connection-list">{group.items.map(row=>{const consumer=profiles.get(row.projectA)!;const provider=row.projectB?profiles.get(row.projectB):undefined;return <article className="connection-row" key={row.id}><RelationshipVisual consumer={consumer} provider={provider} tested={Boolean(provider&&evidence.has(row.id))}/><div className="connection-row-copy"><h3>{displayOpportunityText(row.problem)}</h3>{provider&&<p>{row.reasoning}</p>}<p className="connection-state">{evidence.has(row.id)?`Recorded trial result: ${evidence.get(row.id)}. See the record for its scope.`:provider?'Proposed relationship · compatibility remains unknown.':'No collaborator is named in this record.'}</p><Link className="connection-text-link" href={`/opportunities/${encodeURIComponent(row.id)}`}>Explore opportunity</Link></div></article>})}</div></section>)}
 </div>;
}
