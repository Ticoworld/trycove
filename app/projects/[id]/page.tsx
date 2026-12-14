import {authenticatedUser, isOrganizer, checkProjectPermission} from '../../../lib/authorization';
import {qualifiedCatalogCondition, isQualifiedHistorical} from '../../../lib/qualified-map';
import {BuilderDeclarations} from '../../components/builder-declarations';
import Link from 'next/link';
import {displayOpportunityText} from '../../opportunities/display-text';
import {notFound} from 'next/navigation';
import {and,desc,eq,inArray,or} from 'drizzle-orm';
import {db} from '../../../lib/db';
import {externalSourceSnapshots,footprintObservations,opportunities,projectRepositories,projects,signals,signalIntents,needItems,sourceRecords,technicalFootprints,trialEvidenceRecords,trialRuns} from '../../../lib/schema';
import {CkbDappsProjectSchema,localized,safeHttpUrl,type CkbDappsProject} from '../../../lib/sources/ckbdapps-json';
import {githubRepoPath,normalizedIdentityPath,parsePulseRepo} from '../../../lib/sources/pulse';
import {listPublishedTrials} from '../../../lib/trials/trial-packs';
import functionalDiscovery from '../../../evidence/tc-01e/gate-c-functional/functional-discovery-ui.json';
import {getProjectProblemDomains} from '../../../lib/problem-map-data';
import {getProblemDomain, UNCLASSIFIED_DOMAIN} from '../../../lib/problem-map';
import {places, Landmark} from '../../components/district-art';
import {PassportVisual} from './passport-visual';
import {EvidenceDialog} from './evidence-dialog';
import './passport.css';
import {publicOpportunityIds, canViewOpportunity} from '../../../lib/opportunity-visibility';
import {Fraunces,Geist} from 'next/font/google';
import {publicPageMetadata} from '../../metadata';
const display=Fraunces({subsets:['latin'],style:['normal','italic'],variable:'--passport-display',display:'swap'});
const ui=Geist({subsets:['latin'],variable:'--passport-ui',display:'swap'});

export const dynamic='force-dynamic';
const date=(value:Date|string|null|undefined)=>value?new Date(value).toISOString().slice(0,10):'unknown';

export async function generateMetadata({params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 const [project]=await db.select({name:projects.name,description:projects.description}).from(projects)
  .where(and(eq(projects.id,id),qualifiedCatalogCondition())).limit(1);
 if(!project)return publicPageMetadata('CKB product passport','Review public product details and the source records available on Trycove.');
 return publicPageMetadata(`${project.name} product passport`,project.description||`Review public details and source records for ${project.name} on Trycove.`);
}

export default async function Page({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{region?:string;view?:string}>}){
 const {id}=await params;
 const query=await searchParams;
 const [publicProject]=await db.select().from(projects).where(and(eq(projects.id,id),qualifiedCatalogCondition()));
 let project=publicProject;
 if(!project){
  const user=await authenticatedUser();
  if(user){
   const permitted=await isOrganizer(user.id)||await checkProjectPermission(db,user.id,id,'edit').then(()=>true,()=>false);
   if(permitted) [project]=await db.select().from(projects).where(eq(projects.id,id));
  }
 }
 if(!project)notFound();
 const guidedTrials=(await listPublishedTrials()).filter(room=>room.product.id===project.id);
 const guidedTrial=guidedTrials[0];
 const [allOps,facts,intents,needs,sources,repositories,footprints,problemDomains]=await Promise.all([
  db.select().from(opportunities).where(or(eq(opportunities.projectA,id),eq(opportunities.projectB,id))),
  db.select().from(signals).where(eq(signals.projectId,id)),
  db.select().from(signalIntents).where(eq(signalIntents.projectId,id)),
  db.select().from(needItems).where(eq(needItems.projectId,id)),
  db.select().from(sourceRecords).where(eq(sourceRecords.projectId,id)),
  db.select().from(projectRepositories).where(eq(projectRepositories.projectId,id)),
  db.select().from(technicalFootprints).where(eq(technicalFootprints.projectId,id)).orderBy(desc(technicalFootprints.analyzedAt)).limit(5),
  getProjectProblemDomains(id),
 ]);
 const publicIds=await publicOpportunityIds(allOps);
 const ops=(await Promise.all(allOps.map(async row=>publicIds.has(row.id)||await canViewOpportunity(row)?row:null))).filter((row):row is typeof allOps[number]=>row!==null);
 const opportunityIds=ops.map(x=>x.id);const footprintIds=footprints.map(x=>x.id);
 const [allProjects,observations,interfaceObservations,trials,trialEvents]=await Promise.all([
  db.select({id:projects.id,name:projects.name}).from(projects),
  footprintIds.length?db.select().from(footprintObservations).where(inArray(footprintObservations.footprintId,footprintIds)).orderBy(desc(footprintObservations.startLine)).limit(80):Promise.resolve([]),
  footprints[0]?db.select().from(footprintObservations).where(and(eq(footprintObservations.footprintId,footprints[0].id),inArray(footprintObservations.kind,['transaction_explorer_link','transaction_deep_link','transaction_deep_link_parser','network_contract','declared_network','broadcast']))).orderBy(desc(footprintObservations.startLine)).limit(300):Promise.resolve([]),
  opportunityIds.length?db.select().from(trialEvidenceRecords).where(inArray(trialEvidenceRecords.opportunityId,opportunityIds)).orderBy(desc(trialEvidenceRecords.createdAt)):Promise.resolve([]),
  opportunityIds.length?db.select().from(trialRuns).where(inArray(trialRuns.opportunityId,opportunityIds)).orderBy(desc(trialRuns.observedAt)):Promise.resolve([]),
 ]);
 const hasFunctionalDiscovery=functionalDiscovery.matcher.result.roleAssessments.some(role=>role.projectId===id);
 const names=new Map(allProjects.map(x=>[x.id,x.name]));
 const latestDirectoryRecord=sources.filter(x=>x.source==='CKBdapps JSON').sort((a,b)=>b.observedAt.getTime()-a.observedAt.getTime())[0];let directory:CkbDappsProject|null=null;
 if(latestDirectoryRecord){try{const parsed=JSON.parse(latestDirectoryRecord.raw) as {record?:unknown};const result=CkbDappsProjectSchema.safeParse(parsed.record);if(result.success)directory=result.data}catch{}}
 const repoClaims=[...new Set([project.repository,...repositories.map(x=>x.repository)].filter((x):x is string=>Boolean(x)))];
 const repoPaths=[...new Set(repoClaims.map(githubRepoPath).filter((x):x is string=>Boolean(x)))];
 const identityRows=repoPaths.length?await db.select().from(externalSourceSnapshots).where(and(eq(externalSourceSnapshots.source,'github-repository-identity'),inArray(externalSourceSnapshots.key,repoPaths))).orderBy(desc(externalSourceSnapshots.checkedAt)):[];
 const aliases=new Map<string,string>();const seenIdentity=new Set<string>();for(const row of identityRows){if(seenIdentity.has(row.key))continue;seenIdentity.add(row.key);if(row.status!=='ok'||!row.raw)continue;try{const identity=JSON.parse(row.raw) as {id?:unknown;full_name?:unknown};if(Number.isSafeInteger(identity.id)&&typeof identity.full_name==='string')aliases.set(row.key,normalizedIdentityPath(identity.full_name))}catch{}}
 const pulseKeys=[...new Set([...repoPaths,...aliases.values()])];
 const pulseRows=pulseKeys.length?await db.select().from(externalSourceSnapshots).where(and(eq(externalSourceSnapshots.source,'ckb-pulse-repo'),inArray(externalSourceSnapshots.key,pulseKeys))).orderBy(desc(externalSourceSnapshots.checkedAt)):[];
 const latestPulse=new Map<string,typeof pulseRows[number]>();for(const row of pulseRows)if(!latestPulse.has(row.key))latestPulse.set(row.key,row);
 const pulseByProduct=repoPaths.map(path=>({requestedPath:path,canonicalPath:aliases.get(path)??path,snapshot:latestPulse.get(path)??latestPulse.get(aliases.get(path)??path)})).filter(x=>x.snapshot);
 const activeNeeds=needs.filter(n=>n.supersededAt===null);const sortedNeeds=[...activeNeeds].sort((a,b)=>b.observedAt.getTime()-a.observedAt.getTime()||a.startOffset-b.startOffset);
 const groupedSignals=[{title:'Imported capabilities and needs',items:facts.filter(f=>['capability','provides','need','obstacle','dependency','deployment','environment'].includes(f.kind))}];
 const sourceClaim=(url:string)=>safeHttpUrl(url);
 const primaryWebsite=safeHttpUrl(project.website)??safeHttpUrl(directory?.url);
 const githubClaim=directory?.github&&/^[\w.-]+\/[\w.-]+$/.test(directory.github)?`https://github.com/${directory.github}`:null;
 const interfacePriority=(kind:string)=>kind==='transaction_explorer_link'||kind==='transaction_deep_link'||kind==='transaction_deep_link_parser'?0:kind==='network_contract'?1:kind==='broadcast'?2:kind==='declared_network'?3:4;
 const codeObservations=[...new Map([...interfaceObservations,...observations].filter(o=>['function','interface_declaration','api_route','call_signature','locked_dependency','dependency','declared_network','client_network','transaction_explorer_link','transaction_deep_link','transaction_deep_link_parser','network_contract','broadcast'].includes(o.kind)).map(item=>[item.id,item])).values()].sort((a,b)=>interfacePriority(a.kind)-interfacePriority(b.kind)||a.path.localeCompare(b.path)||a.startLine-b.startLine);
 const membershipSlugs=Object.keys(places).filter(slug=>problemDomains.has(slug));
 const district=query.region&&membershipSlugs.includes(query.region)?query.region:membershipSlugs[0];
 const districtInfo=district?places[district]:undefined;
 const view=['overview','connections','trials','evidence'].includes(query.view??'')?query.view!:'overview';
 const tabHref=(section:string)=>`/projects/${encodeURIComponent(id)}?${new URLSearchParams({...district?{region:district}:{},...section==='overview'?{}:{view:section}})}`;
 const mapParams=new URLSearchParams({region:district??'unclassified',project:id});
 const sourceLogo=safeHttpUrl(directory?.logo);const logo=sourceLogo?.startsWith('https://')?sourceLogo:undefined;
 return <div className={`passport ${display.variable} ${ui.variable}`} style={{'--district-accent':districtInfo?.color??'#ded8ca'} as React.CSSProperties}>
  <Link className="passport-return" href={`/map?${mapParams}`}><span className="passport-return-mark" aria-hidden="true">{districtInfo?<svg viewBox="-110 -95 220 185"><g fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"><Landmark kind={districtInfo.kind}/></g></svg>:<span>✦</span>}</span><span>Problem Map<small>{district?getProblemDomain(district)?.title:'Unmapped projects'}</small></span></Link>
  <section className="passport-hero"><div className="passport-intro"><div className="passport-identity"><h1>{project.name}</h1><PassportVisual name={project.name} logo={logo} kind={districtInfo?.kind}/></div><p className="passport-description">{project.description||localized(directory?.tagline)||'No product description is available from the imported sources.'}</p><p className="passport-availability">{publicProject&&isQualifiedHistorical(project.id)?'Older listing':'From public sources'} · May be out of date · Source: {sourceClaim(project.sourceUrl)?<a href={sourceClaim(project.sourceUrl)} rel="noreferrer">project listing</a>:'project record'}{latestDirectoryRecord&&<> · CKBdapps · observed {date(latestDirectoryRecord.observedAt)}</>}</p><div className="passport-actions">{guidedTrial&&<Link className="passport-button" href={`/trials/rooms/${guidedTrial.id}`}>Try this app</Link>}{primaryWebsite&&<a className={guidedTrial?'passport-button secondary':'passport-button'} href={primaryWebsite} rel="noreferrer">Visit website</a>}{githubClaim&&<a className="passport-button secondary" href={githubClaim} rel="noreferrer">View repository</a>}</div></div></section>
  <nav className="passport-tabs" aria-label="Passport sections">{(['connections','trials','evidence'] as const).map(section=><Link key={section} aria-current={view===section?'page':undefined} href={tabHref(section)}>{section==='evidence'?'Sources':section[0].toUpperCase()+section.slice(1)}</Link>)}</nav>
  <div className="passport-content" key={view}>
  {view==='overview'&&<section className="passport-landing" aria-label={`${project.name} activity`}>{sortedNeeds.length?<div className="passport-need"><blockquote>{displayOpportunityText(sortedNeeds[0].excerpt)}</blockquote><p className="passport-note">From a public source</p><Link className="passport-link" href={tabHref('connections')}>See documented needs</Link></div>:ops.length?<p><Link className="passport-link" href={tabHref('connections')}>View saved relationships</Link></p>:!guidedTrials.length&&<div className="passport-empty-note"><svg viewBox="0 0 104 84" aria-hidden="true"><path d="M11 25h33l8 9h41l-8 35H17z" fill="var(--district-accent)" stroke="#29263b" strokeWidth="3" strokeLinejoin="round"/><path d="M21 33V18h54v16M28 25h37M28 30h23" fill="#fffaf0" stroke="#29263b" strokeWidth="3" strokeLinecap="round"/><path d="M10 40h84l-9 29H20z" fill="#fffaf0" stroke="#29263b" strokeWidth="3" strokeLinejoin="round"/><path d="M79 8l4-5m8 11 6-2M13 12l-5-4" stroke="#29263b" strokeWidth="3" strokeLinecap="round"/></svg><p>Nothing here yet: no needs, connections or trials.</p></div>}<BuilderDeclarations projectId={id}/></section>}
  {view==='connections'&&<section className="passport-section"><h2>Needs and relationships</h2><p className="passport-lead">Taken from public sources. Nothing here is confirmed yet.</p>{sortedNeeds.length>0&&<><h3>Documented needs</h3><div className="passport-rows">{sortedNeeds.map(need=><article key={need.id}><p>{displayOpportunityText(need.excerpt)}</p><small>{need.category.replaceAll('-',' ')} · {date(need.observedAt)}</small>{sourceClaim(need.sourceUrl)&&<a href={sourceClaim(need.sourceUrl)} rel="noreferrer">View source</a>}</article>)}</div></>}
   <h3>Saved relationships</h3>{ops.length?<div className="passport-rows">{ops.map(o=><article key={o.id}><h4>{names.get(o.projectA)}{o.projectB?` and ${names.get(o.projectB)}`:' · no provider found'}</h4><p>{displayOpportunityText(o.problem)}</p><Link href={`/opportunities/${encodeURIComponent(o.id)}`}>See details</Link></article>)}</div>:<div className="passport-empty"><p>No saved relationship is linked to this product yet.</p><Link href="/opportunities">Explore connections</Link></div>}{hasFunctionalDiscovery&&<p><Link className="passport-link" href={`/functional-discovery?product=${encodeURIComponent(id)}`}>See related research</Link></p>}</section>}
  {view==='trials'&&<section className="passport-section passport-trials"><h2>Trials</h2>{guidedTrials.map(room=><article className="passport-feature" key={room.id}><h3>Guided trial · {room.application.name}</h3><p>Attempt guided tasks in {room.application.name}. Session notes and outcomes are private.</p><Link className="passport-button" href={`/trials/rooms/${room.id}`}>View trial</Link>{room.problemMap&&<p><Link href={`/opportunities/${encodeURIComponent(room.problemMap.opportunityId)}`}>See what the builders asked</Link></p>}</article>)}{trials.length||trialEvents.length?<><h3>Automated checks</h3><p className="passport-note">Run by code, not by people.</p><div className="passport-rows">{trials.map(record=><article key={record.id}><small>{record.result}</small><h4>{record.mode.replaceAll('-',' ')}</h4><p>{date(record.createdAt)}</p><Link href={`/trials/${encodeURIComponent(record.id)}`}>View check</Link></article>)}{trialEvents.map((record,index)=><article key={`trial-${index}`}><small>Trial record · {record.result} · {date(record.observedAt)}</small><p>{displayOpportunityText(record.details)}</p></article>)}</div></>:guidedTrials.length?<p className="passport-note">No automated checks yet.</p>:<div className="passport-trial-empty"><svg viewBox="0 0 160 130" aria-hidden="true"><path d="M20 91h120M29 91V35h102v56M22 35l15-18h86l15 18" fill="var(--district-accent)" stroke="#29263b" strokeWidth="4" strokeLinejoin="round"/><path d="M48 91V52h64v39M48 64h64M59 73h12m18 0h12" fill="#fffaf0" stroke="#29263b" strokeWidth="4" strokeLinecap="round"/><path d="M19 108h122M53 113h54" stroke="#29263b" strokeWidth="3" strokeLinecap="round"/></svg><div><h3>No trials on file yet</h3><p>No guided trial is open for {project.name}.</p><Link className="passport-button secondary" href="/trials">See other trials</Link></div></div>}</section>}
  {view==='evidence'&&<section className="passport-section"><h2>Sources</h2><p className="passport-lead">Where this information comes from. Trycove has not checked these claims.</p><ul className="passport-sources">{[...new Set([project.sourceUrl,...repositories.map(repo=>repo.repository),...sources.map(source=>source.sourceUrl),...groupedSignals.flatMap(group=>group.items).map(item=>item.sourceUrl)].map(url=>sourceClaim(url)).filter((url):url is string=>!!url))].map(url=><li key={url}><a href={url} rel="noreferrer">{url.replace(/^https?:\/\/(www\.)?/,'')}</a></li>)}</ul></section>}
  </div>
 </div>;
}
