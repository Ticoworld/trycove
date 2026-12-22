import {TrailBar} from '../../components/trail-bar';
import {authenticatedUser, isOrganizer, checkProjectPermission} from '../../../lib/authorization';
import {hasOrganizerSession} from '../../../lib/organizer-auth';
import {qualifiedCatalogCondition, isQualifiedHistorical} from '../../../lib/qualified-map';
import {trialLabel} from '../../../lib/trials/trial-label';
import {BuilderDeclarations} from '../../components/builder-declarations';
import {cache} from 'react';
import {declarations} from '../../../lib/declarations';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {and,desc,eq,inArray,isNull,or} from 'drizzle-orm';
import {db} from '../../../lib/db';
import {publicData} from '../../../lib/public-cache';
import {externalSourceSnapshots,feedbackListingConsents,handoffReports,footprintObservations,opportunities,projectRepositories,projects,signals,signalIntents,needItems,sourceRecords,technicalFootprints,trialEvidenceRecords,trialRuns} from '../../../lib/schema';
import {CkbDappsProjectSchema,localized,safeHttpUrl,type CkbDappsProject} from '../../../lib/sources/ckbdapps-json';
import {githubRepoPath,normalizedIdentityPath,parsePulseRepo} from '../../../lib/sources/pulse';
import {listPublishedTrials} from '../../../lib/trials/trial-packs';
import functionalDiscovery from '../../../evidence/tc-01e/gate-c-functional/functional-discovery-ui.json';
import {getProblemMapOverview,getProjectProblemDomains} from '../../../lib/problem-map-data';
import {getProblemDomain, UNCLASSIFIED_DOMAIN} from '../../../lib/problem-map';
import {areaBySlug,COVE_AREAS,createDepth,floatPosition,LEVELS,toSheet} from '../../../lib/chart/cove';
import {getCoveData} from '../../../lib/chart/data';
import {chartPlates} from '../../components/chart-art';
import {Relief} from './relief';
import {displayOpportunityText} from '../../opportunities/display-text';
import {TrialMark} from '../../trials/trial-visual';
import {EvidenceDialog} from './evidence-dialog';
import '../catalog.css';
import './passport.css';
import {trialLogos} from '../../trials/trial-media';
import {canManageOpportunity, listOpportunities, publicOpportunityIds} from '../../../lib/opportunity-visibility';
import {publicPageMetadata} from '../../metadata';
import {ReportListing} from '../../components/report-listing';

export const dynamic='force-dynamic';
const date=(value:Date|string|null|undefined)=>value?new Date(value).toISOString().slice(0,10):'unknown';

/** Read once, for the page's title and the page itself. */
const publicProduct=cache(async(id:string)=>(await db.select().from(projects).where(and(eq(projects.id,id),qualifiedCatalogCondition())).limit(1))[0]);

export async function generateMetadata({params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 const project=(await getProblemMapOverview()).projects.find(item=>item.id===id)??await publicProduct(id);
 if(!project)return {title:'CKB product',robots:{index:false,follow:false}};
 return publicPageMetadata(`${project.name} on CKB`,project.description||`Review public details and source records for ${project.name} on Trycove.`,`/projects/${encodeURIComponent(id)}`);
}

/** Everything the database holds about one product. `mayManage` says which requests that are not public this person may see. */
async function gather(id:string,mayManage:(row:typeof opportunities.$inferSelect)=>Promise<boolean>){
 // Everything that needs only the id goes out together: each separate trip to the database is time someone spends waiting.
 const [[project],everyOpportunity,facts,intents,needs,sources,repositories,footprints,allProjects,shared]=await Promise.all([
  db.select().from(projects).where(eq(projects.id,id)).limit(1),listOpportunities(),
  db.select().from(signals).where(eq(signals.projectId,id)),
  db.select().from(signalIntents).where(eq(signalIntents.projectId,id)),
  db.select().from(needItems).where(eq(needItems.projectId,id)),
  db.select().from(sourceRecords).where(eq(sourceRecords.projectId,id)),
  db.select().from(projectRepositories).where(eq(projectRepositories.projectId,id)),
  db.select().from(technicalFootprints).where(eq(technicalFootprints.projectId,id)).orderBy(desc(technicalFootprints.analyzedAt)).limit(5),
  db.select({id:projects.id,name:projects.name}).from(projects),
  db.select({token:handoffReports.shareToken}).from(handoffReports).innerJoin(feedbackListingConsents,eq(handoffReports.id,feedbackListingConsents.reportId)).where(and(eq(handoffReports.projectId,id),eq(handoffReports.kind,'feedback'),isNull(handoffReports.revokedAt))).orderBy(desc(handoffReports.createdAt)),
 ]);
 if(!project)return null;
 const allOps=everyOpportunity.filter(row=>row.projectA===id||row.projectB===id);
 const publicIds=await publicOpportunityIds(allOps);
 const ops=(await Promise.all(allOps.map(async row=>publicIds.has(row.id)||await mayManage(row)?row:null))).filter((row):row is typeof allOps[number]=>row!==null);
 const opportunityIds=ops.map(x=>x.id);const footprintIds=footprints.map(x=>x.id);
 const repoClaims=[...new Set([project.repository,...repositories.map(x=>x.repository)].filter((x):x is string=>Boolean(x)))];
 const repoPaths=[...new Set(repoClaims.map(githubRepoPath).filter((x):x is string=>Boolean(x)))];
 const [observations,interfaceObservations,trials,trialEvents,identityRows]=await Promise.all([
  footprintIds.length?db.select().from(footprintObservations).where(inArray(footprintObservations.footprintId,footprintIds)).orderBy(desc(footprintObservations.startLine)).limit(80):Promise.resolve([]),
  footprints[0]?db.select().from(footprintObservations).where(and(eq(footprintObservations.footprintId,footprints[0].id),inArray(footprintObservations.kind,['transaction_explorer_link','transaction_deep_link','transaction_deep_link_parser','network_contract','declared_network','broadcast']))).orderBy(desc(footprintObservations.startLine)).limit(300):Promise.resolve([]),
  opportunityIds.length?db.select().from(trialEvidenceRecords).where(inArray(trialEvidenceRecords.opportunityId,opportunityIds)).orderBy(desc(trialEvidenceRecords.createdAt)):Promise.resolve([]),
  opportunityIds.length?db.select().from(trialRuns).where(inArray(trialRuns.opportunityId,opportunityIds)).orderBy(desc(trialRuns.observedAt)):Promise.resolve([]),
  repoPaths.length?db.select().from(externalSourceSnapshots).where(and(eq(externalSourceSnapshots.source,'github-repository-identity'),inArray(externalSourceSnapshots.key,repoPaths))).orderBy(desc(externalSourceSnapshots.checkedAt)):Promise.resolve([]),
 ]);
 const aliases=new Map<string,string>();const seenIdentity=new Set<string>();for(const row of identityRows){if(seenIdentity.has(row.key))continue;seenIdentity.add(row.key);if(row.status!=='ok'||!row.raw)continue;try{const identity=JSON.parse(row.raw) as {id?:unknown;full_name?:unknown};if(Number.isSafeInteger(identity.id)&&typeof identity.full_name==='string')aliases.set(row.key,normalizedIdentityPath(identity.full_name))}catch{}}
 const pulseKeys=[...new Set([...repoPaths,...aliases.values()])];
 const pulseRows=await (pulseKeys.length?db.select().from(externalSourceSnapshots).where(and(eq(externalSourceSnapshots.source,'ckb-pulse-repo'),inArray(externalSourceSnapshots.key,pulseKeys))).orderBy(desc(externalSourceSnapshots.checkedAt)):Promise.resolve([]));
 return {project,ops,facts,intents,needs,sources,repositories,footprints,allProjects,shared,repoPaths,observations,interfaceObservations,trials,trialEvents,aliases,pulseRows};
}
/** The same for everybody who is not signed in, so it is shared. Only asked for products in the public catalog. */
const publicRecord=publicData('product',(id:string)=>gather(id,async()=>false));

export default async function Page({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{region?:string}>}){
 const {id}=await params;
 const query=await searchParams;
 const [everyTrial,cove,problemDomains,viewer]=await Promise.all([listPublishedTrials(),getCoveData(),getProjectProblemDomains(id),
  hasOrganizerSession().then(async organizer=>organizer||Boolean(await authenticatedUser()))]);
 const listed=cove.products.some(item=>item.id===id);
 const publicProject=listed||Boolean(await publicProduct(id));
 if(!publicProject){
  const user=await authenticatedUser();
  if(!user||!(await isOrganizer(user.id)||await checkProjectPermission(db,user.id,id,'edit').then(()=>true,()=>false)))notFound();
 }
 const [record]=await Promise.all([listed&&!viewer?publicRecord(id):gather(id,canManageOpportunity),declarations(id,false)]);
 if(!record)notFound();
 const {project,ops,facts,intents,needs,sources,repositories,footprints,allProjects,shared,repoPaths,observations,interfaceObservations,trials,trialEvents,aliases,pulseRows}=record;
 const guidedTrials=everyTrial.filter(room=>room.product.id===project.id);
 const guidedTrial=guidedTrials[0];
 const hasFunctionalDiscovery=functionalDiscovery.matcher.result.roleAssessments.some(role=>role.projectId===id);
 const names=new Map(allProjects.map(x=>[x.id,x.name]));
 const latestDirectoryRecord=sources.filter(x=>x.source==='CKBdapps JSON').sort((a,b)=>b.observedAt.getTime()-a.observedAt.getTime())[0];let directory:CkbDappsProject|null=null;
 if(latestDirectoryRecord){try{const parsed=JSON.parse(latestDirectoryRecord.raw) as {record?:unknown};const result=CkbDappsProjectSchema.safeParse(parsed.record);if(result.success)directory=result.data}catch{}}
 const membershipSlugs=COVE_AREAS.map(area=>area.slug).filter(slug=>problemDomains.has(slug));
 const district=query.region&&membershipSlugs.includes(query.region)?query.region:membershipSlugs[0];
 // The same spot this product has on the map.
 const place=areaBySlug(district??UNCLASSIFIED_DOMAIN.slug)!;
 const neighbours=cove.products.filter(item=>district?item.area===district:!item.area);
 const start=Math.max(0,neighbours.findIndex(item=>item.id===id)),around=[...neighbours.slice(start+1),...neighbours.slice(0,start)].filter(item=>item.id!==id).slice(0,6);
 const nearLogos=await trialLogos(around.map(item=>item.id));
 const latestPulse=new Map<string,typeof pulseRows[number]>();for(const row of pulseRows)if(!latestPulse.has(row.key))latestPulse.set(row.key,row);
 const pulseByProduct=repoPaths.map(path=>({requestedPath:path,canonicalPath:aliases.get(path)??path,snapshot:latestPulse.get(path)??latestPulse.get(aliases.get(path)??path)})).filter(x=>x.snapshot);
 const activeNeeds=needs.filter(n=>n.supersededAt===null);const sortedNeeds=[...activeNeeds].sort((a,b)=>b.observedAt.getTime()-a.observedAt.getTime()||a.startOffset-b.startOffset);
 const groupedSignals=[{title:'Imported capabilities and needs',items:facts.filter(f=>['capability','provides','need','obstacle','dependency','deployment','environment'].includes(f.kind))}];
 const sourceClaim=(url:string)=>safeHttpUrl(url);
 const primaryWebsite=safeHttpUrl(project.website)??safeHttpUrl(directory?.url);
 const githubClaim=directory?.github&&/^[\w.-]+\/[\w.-]+$/.test(directory.github)?`https://github.com/${directory.github}`:null;
 const interfacePriority=(kind:string)=>kind==='transaction_explorer_link'||kind==='transaction_deep_link'||kind==='transaction_deep_link_parser'?0:kind==='network_contract'?1:kind==='broadcast'?2:kind==='declared_network'?3:4;
 const codeObservations=[...new Map([...interfaceObservations,...observations].filter(o=>['function','interface_declaration','api_route','call_signature','locked_dependency','dependency','declared_network','client_network','transaction_explorer_link','transaction_deep_link','transaction_deep_link_parser','network_contract','broadcast'].includes(o.kind)).map(item=>[item.id,item])).values()].sort((a,b)=>interfacePriority(a.kind)-interfacePriority(b.kind)||a.path.localeCompare(b.path)||a.startLine-b.startLine);
 const spot=floatPosition(place,Math.max(0,neighbours.findIndex(item=>item.id===id)));
 const at=toSheet(spot.x,spot.z);
 const mapParams=new URLSearchParams({region:district??'unclassified',project:id});
 const sourceLogo=safeHttpUrl(directory?.logo);const logo=sourceLogo?.startsWith('https://')?sourceLogo:undefined;
 const openTrial=cove.trials.find(trial=>trial.id===guidedTrial?.id);
 const claims=groupedSignals.flatMap(group=>group.items);
 const code=githubClaim??safeHttpUrl(project.repository);
 const others=ops.filter(o=>o.projectB);
 // The model shows the water around this product. Everything on it sits where the map puts it.
 const depthAt=createDepth(cove.counts);const VIEW=560,near=neighbours.flatMap((item,index)=>{if(item.id===id)return [];const p=floatPosition(place,index),q=toSheet(p.x,p.z),left=(q.x-at.x)/VIEW,top=(q.y-at.y)/VIEW;return Math.hypot(left,top)<.46?[{id:item.id,left,top,plate:LEVELS.filter(level=>depthAt(p.x,p.z)>level).length}]:[]});
 const depth=depthAt(spot.x,spot.z),plate=LEVELS.filter(level=>depth>level).length;
 const longDate=(value:Date)=>value.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
 const codeRead=footprints.length>0||codeObservations.length>0;
 return <><TrailBar href={`/map?${mapParams}`}>{district?place.name:'the map'}</TrailBar><div className="passport bleed">
  <section className="passport-hero">
   <Relief>
    {chartPlates({counts:cove.counts,x:at.x,y:at.y,size:VIEW}).map((sheet,index)=><div className="relief-plate" key={index} style={{'--level':index} as React.CSSProperties}>{sheet}</div>)}
    {near.map(item=><i className="relief-dot" key={item.id} style={{left:`${50+item.left*100}%`,top:`${50+item.top*100}%`,'--plate':item.plate,'--far':Math.hypot(item.left,item.top)/.46} as React.CSSProperties}/>)}
    <div className="relief-shadow" style={{'--plate':plate} as React.CSSProperties}/>
    <svg className="relief-rim" viewBox="0 0 100 100"><circle cx="50" cy="50" r="49" strokeWidth="1.25" stroke="#c9d6dd"/><circle cx="50" cy="50" r="49" strokeWidth=".6" stroke="#36505f" pathLength="120" strokeDasharray=".14 .86"/><circle cx="50" cy="50" r="49" strokeWidth="1.25" stroke="#36505f" pathLength="12" strokeDasharray=".03 .97"/></svg>
    <div className="relief-rings"><b/><i/><i/></div>
    <div className="relief-float"><TrialMark name={project.name} logo={logo}/></div>
   </Relief>
   <div className="passport-words">
    
    <h1>{project.name}</h1>
    <p className="passport-description">{project.description||localized(directory?.tagline)||'Nobody has written a description yet.'}</p>
    <div className="passport-actions">{guidedTrial&&<Link className="button" href={`/trials/rooms/${guidedTrial.id}`}>Try it</Link>}{primaryWebsite&&<a className={guidedTrial?'button secondary':'button'} href={primaryWebsite} rel="noreferrer">Website</a>}{code&&<a className="button secondary" href={code} rel="noreferrer">Code</a>}</div>
   </div>
   <div className="passport-where"><p>{district?<>Sits in <b>{place.name}</b>{neighbours.length>1&&<>, with {neighbours.length-1} {neighbours.length===2?'other':'others'}</>}</>:'Its place on the map'}</p><Link className="quiet" href={`/map?${mapParams}`}>See it on the map</Link></div>
  </section>
  <div className="passport-body">
  <section className="sounding" aria-labelledby="sounding-heading">
   <h2 id="sounding-heading">What we know so far</h2>
   <ol>
    <li data-known="true"><h3>Somebody listed it</h3><p>{project.registryState?'Its own builder did.':latestDirectoryRecord?`CKBdapps did. Last seen ${longDate(latestDirectoryRecord.observedAt)}.`:`Last seen ${longDate(project.observedAt)}.`}</p><EvidenceDialog title="See the record" description="Where this listing comes from."><p>{sources.length} saved {sources.length===1?'record':'records'}. Last seen {date(project.observedAt)}.</p>{sourceClaim(project.sourceUrl)&&<p><a href={sourceClaim(project.sourceUrl)} rel="noreferrer">Inspect primary source</a> · revision {project.revision.slice(0,16)}</p>}{directory?<><p>CKBdapps metadata observed {date(latestDirectoryRecord?.observedAt)}. Testnet field: {directory.testnet===undefined?'unknown':String(directory.testnet)}; community field: {directory.community===undefined?'unknown':String(directory.community)}; listed: {directory.listed??'unknown'}; verified metadata: {typeof directory.verified==='string'?directory.verified:'unknown'}.</p><p>Categories: {(directory.categories??[]).join(', ')||'not provided'} · Group: {directory.group??'not provided'}</p>{Object.entries(directory.page??{}).map(([language,url])=>safeHttpUrl(url)?<p key={language}><a href={safeHttpUrl(url)} rel="noreferrer">CKBdapps {language} page</a></p>:null)}{Object.entries(directory.links??{}).map(([kind,value])=><p key={kind}>{kind}: {typeof value==='string'?value:'unavailable'}</p>)}</>:<p>No validated CKBdapps record is associated with this product.</p>}{sources.map(source=><p key={source.id}>{source.source} · {date(source.observedAt)} · {source.revision.slice(0,16)} {safeHttpUrl(source.sourceUrl)&&<a href={safeHttpUrl(source.sourceUrl)} rel="noreferrer">Source</a>}</p>)}</EvidenceDialog></li>
    <li data-known={codeRead}><h3>{codeRead?'We read its code':'We haven’t read its code'}</h3><p>{codeRead?footprints[0]?`${footprints[0].fileCount} files. Reading isn’t running.`:'Reading isn’t running.':repositories.length?'We know where it lives.':'No repository on record.'}</p>{(repositories.length>0||footprints.length>0||codeObservations.length>0)&&<EvidenceDialog title={codeRead?'See what we read':'See the repository'} description={`${repositories.length} ${repositories.length===1?'association':'associations'} · ${codeObservations.length} code ${codeObservations.length===1?'observation':'observations'}`}>{repositories.length?repositories.map(repo=><article key={repo.id}><h3>{repo.role}</h3>{githubRepoPath(repo.repository)&&<p><a href={repo.repository} rel="noreferrer">{repo.repository}</a></p>}<p>{repo.verification} · {date(repo.observedAt)} · revision {repo.revision.slice(0,12)} {sourceClaim(repo.sourceUrl)&&<a href={sourceClaim(repo.sourceUrl)} rel="noreferrer">Source</a>}</p></article>):<p>No additional repository associations have been sourced.</p>}{footprints.map(footprint=><article key={footprint.id}><h3>Source analysis · {footprint.status}</h3><p>Revision {footprint.revision.slice(0,12)} · {footprint.fileCount} files · analyzer {footprint.analyzerVersion} · observed {date(footprint.analyzedAt)}. Source analysis does not establish runtime behavior or deployment state.</p><Link href={`/projects/${encodeURIComponent(footprint.projectId)}/footprints/${encodeURIComponent(footprint.id)}`}>Open the full reading</Link></article>)}<h3>Pinned code observations</h3>{codeObservations.length?codeObservations.map(o=><article key={o.id}><p>{o.kind} · {o.verification} · {o.fact}</p><a href={`${o.repository}/blob/${o.revision}/${o.path}#L${o.startLine}`} rel="noreferrer">{o.path}:{o.startLine}</a><p>Revision {o.revision.slice(0,12)} · lines {o.startLine}–{o.endLine}{o.unknowns?` · ${o.unknowns}`:''}</p></article>):<p>No pinned repository observations are recorded.</p>}</EvidenceDialog>}</li>
    <li data-known={Boolean(openTrial)} data-hot={Boolean(openTrial)}><h3>{openTrial?'It’s open to try':'It isn’t open to try'}</h3>{openTrial?<><p>{openTrial.steps.length} {openTrial.steps.length===1?'step':'steps'}, starting with “{openTrial.steps[0]?.title}”.</p><Link className="quiet" href={`/trials/rooms/${openTrial.id}`}>See the steps</Link></>:<><p>Its builder hasn’t set up a trial here.</p>{publicProject&&<Link className="quiet" href={`/account?project=${encodeURIComponent(id)}`}>Is it yours? Let people try it</Link>}</>}</li>
    <li data-known={shared.length>0}><h3>{shared.length?`${shared.length} ${shared.length===1?'report':'reports'} came back`:'Nobody has reported back'}</h3><p>{shared.length?'In their own words.':openTrial?'You could be the first.':'That part is still dark.'}</p>{shared[0]&&<Link className="quiet" href={`/share/${shared[0].token}`}>Read the latest</Link>}</li>
   </ol>
  </section>
  {guidedTrials.length>1&&<section><h2>More to try</h2><div className="bar">{guidedTrials.slice(1).map(room=><Link className="button secondary" key={room.id} href={`/trials/rooms/${room.id}`}>{trialLabel(room)??room.product.name}</Link>)}</div></section>}
  {sortedNeeds.length>0&&<section><h2>{project.name} is looking for</h2><ul className="passport-asks">{sortedNeeds.slice(0,3).map(need=><li key={need.id}><blockquote>{need.excerpt}</blockquote><small>{date(need.observedAt)}{sourceClaim(need.sourceUrl)&&<> · <a href={sourceClaim(need.sourceUrl)} rel="noreferrer">where they said it</a></>}</small></li>)}</ul>
   {sortedNeeds.length>3&&<details><summary>{sortedNeeds.length-3} more</summary><ul className="passport-asks">{sortedNeeds.slice(3).map(need=><li key={need.id}><blockquote>{need.excerpt}</blockquote><small>{date(need.observedAt)}{sourceClaim(need.sourceUrl)&&<> · <a href={sourceClaim(need.sourceUrl)} rel="noreferrer">where they said it</a></>}</small></li>)}</ul></details>}</section>}
  {ops.length>0&&<section><h2>{others.length?'Who it might work with':'Asking for help'}</h2><div className="passport-ties">{ops.map(o=>{const other=o.projectA===id?o.projectB:o.projectA;return <Link key={o.id} href={`/opportunities/${encodeURIComponent(o.id)}`}><strong>{other?names.get(other):'Open to anyone'}</strong><span>{displayOpportunityText(o.problem)}</span><span className="quiet">Read more</span></Link>})}</div></section>}
  <BuilderDeclarations projectId={id}/>
  {(trials.length>0||trialEvents.length>0)&&<section><h2>Technical runs</h2><div className="passport-ties">{trials.map(record=><Link key={record.id} href={`/trials/${encodeURIComponent(record.id)}`}><strong>{record.result}</strong><span>{record.mode.replaceAll('-',' ')}, {date(record.createdAt)}</span><span className="quiet">See the run</span></Link>)}{trialEvents.map((record,index)=><div key={index}><strong>{record.result}</strong><span>{record.details} {date(record.observedAt)}</span></div>)}</div></section>}
  {around.length>0&&<section className="passport-near"><div className="catalog-head"><h2>{district?<>More in {place.name}</>:'More to look at'}</h2><Link className="button secondary" href={`/map?region=${district??'unclassified'}`}>See all {neighbours.length} on the map</Link></div>
   <div className="float-line">{around.map(item=><Link className="float-item" key={item.id} href={`/projects/${encodeURIComponent(item.id)}${district?`?region=${district}`:''}`}><TrialMark name={item.name} logo={nearLogos.get(item.id)}/><h3>{item.name}</h3></Link>)}</div></section>}
  <footer className="passport-records"><p>{project.registryState?'Listed by its builder.':publicProject&&isQualifiedHistorical(project.id)?'From an older public record.':'From public records.'} We haven’t checked that it works.</p>
   <div className="bar">
   {problemDomains.size>0&&<EvidenceDialog title={district?`Why it’s in ${place.name}`:'Where it’s placed'} description={membershipSlugs.length?`${membershipSlugs.length} ${membershipSlugs.length===1?'area':'areas'}`:'No supported area'}>{problemDomains.size?[...problemDomains.entries()].map(([slug,reasons])=><article key={slug}><h3>{getProblemDomain(slug)?.title??slug}</h3>{reasons.map((reason,index)=><p key={index}>{reason.label}{reason.verification?` · ${reason.verification}`:''} {reason.opportunityId?<Link href={`/opportunities/${encodeURIComponent(reason.opportunityId)}`}>Saved record</Link>:safeHttpUrl(reason.sourceUrl)?<a href={safeHttpUrl(reason.sourceUrl)} rel="noreferrer">Source</a>:null}</p>)}</article>):<p>No supported area is recorded.</p>}</EvidenceDialog>}
   {(claims.length>0||intents.length>0)&&<EvidenceDialog title="What was claimed" description={`${claims.length} claims · ${intents.length} interpreted signals`}>{claims.length?claims.map(f=><article key={f.id}><p>{f.claim}</p><p>{f.verification} · {date(f.observedAt)} {sourceClaim(f.sourceUrl)&&<a href={sourceClaim(f.sourceUrl)} rel="noreferrer">Source</a>}</p></article>):<p>No structured source claims are recorded.</p>}{intents.map(intent=><article key={intent.id}><p>{intent.direction} · {intent.intentType} · {intent.scope.replaceAll('-',' ')}</p><p>{intent.verification} {sourceClaim(intent.sourceUrl)&&<a href={sourceClaim(intent.sourceUrl)} rel="noreferrer">Source</a>}</p></article>)}</EvidenceDialog>}
   {pulseByProduct.length>0&&<EvidenceDialog title="Recent code activity" description={pulseByProduct.length?`${pulseByProduct.length} ${pulseByProduct.length===1?'repository':'repositories'} with activity snapshots`:'No linked activity snapshots'}><p>Pulse records repository events; they do not establish deployment, compatibility or adoption.</p>{pulseByProduct.length?pulseByProduct.map(({requestedPath,canonicalPath,snapshot})=>{if(!snapshot)return null;let activity:ReturnType<typeof parsePulseRepo>|null=null;try{if(snapshot.raw)activity=parsePulseRepo(snapshot.raw)}catch{}return <article key={requestedPath}><h3>{canonicalPath}</h3><p>{requestedPath!==canonicalPath?`Source alias: ${requestedPath} · `:''}{snapshot.status} · checked {date(snapshot.checkedAt)} · revision {snapshot.sourceRevision?.slice(0,12)??'unknown'}</p>{activity?<><p>Last push: {activity.pushedAt??'unknown'} · stars: {activity.stars??'unknown'} · language: {activity.lang??'unknown'}</p>{activity.events?.slice(0,4).map((event,index)=><p key={index}>{event.kind}: {event.title??event.ref??event.at} · {event.at} {safeHttpUrl(event.url)&&<a href={safeHttpUrl(event.url)} rel="noreferrer">Source</a>}</p>)}</>:<p>Repository detail unavailable.</p>}<a href={`https://pulse-lab.lusocryptolabs.com/api/repo?name=${encodeURIComponent(canonicalPath)}`} rel="noreferrer">Inspect Pulse source</a></article>}):<p>No Pulse detail is linked. Missing coverage does not imply inactivity.</p>}</EvidenceDialog>}
   {hasFunctionalDiscovery&&<Link className="quiet" href={`/functional-discovery?product=${encodeURIComponent(id)}`}>Our matching notes</Link>}
   {publicProject&&<ReportListing projectId={id}/>}
   </div>
  </footer>
  </div>
 </div></>;
}
