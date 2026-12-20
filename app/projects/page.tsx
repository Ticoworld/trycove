import {trialLogos} from '../trials/trial-media';
import {TrialMark} from '../trials/trial-visual';
import {CatalogFilters} from './catalog-filters';
import {ExploreSwitch} from '../components/explore-switch';
import './catalog.css';
import {qualifiedCatalogCondition, qualifiedPreviewEnabled} from '../../lib/qualified-map';
import Link from 'next/link';
import {and,asc,desc,eq,ilike,inArray,or} from 'drizzle-orm';
import {db} from '../../lib/db';
import {publicData} from '../../lib/public-cache';
import {getCoveData} from '../../lib/chart/data';
import {externalSourceSnapshots,footprintObservations,needItems,projectRepositories,projects,signals} from '../../lib/schema';
import {githubRepoPath,isCkbPulseLead,parsePulseState} from '../../lib/sources/pulse';
import {publicPageMetadata} from '../metadata';

export const dynamic='force-dynamic';
export const metadata=publicPageMetadata(
 'CKB project catalog',
 'Search CKB products by what they do, their documented needs, and source-linked code observations.',
);

/** The whole list and the kinds to filter it by. */
const wholeCatalog=publicData('catalog',()=>db.select().from(projects).where(qualifiedCatalogCondition()).orderBy(asc(projects.name)).limit(300));
const catalogKinds=publicData('catalog-kinds',async()=>{
 const rows=await db.select({claim:signals.claim}).from(signals).where(and(eq(signals.kind,'product-category'),
  inArray(signals.projectId,db.select({id:projects.id}).from(projects).where(qualifiedCatalogCondition()))));
 return [...new Set(rows.map(x=>x.claim.replace(/^CKBdapps category: /,'')))].sort((a,b)=>a.localeCompare(b));
});

const categories=[
 ['adoption','Adoption and first users'],
 ['distribution','Distribution and reach'],
 ['feature-request','Feature and capability requests'],
 ['infrastructure','Infrastructure and operations'],
 ['integration','Integrations'],
 ['product-feedback','Product feedback'],
 ['security','Security'],
 ['technical-review','Technical review'],
 ['user-testing','User testing'],
 ['validation','Technical validation'],
 ['unknown','Unclassified needs'],
] as const;

export default async function Page({searchParams}:{searchParams:Promise<{q?:string;needCategory?:string;category?:string}>}){
 const params=await searchParams;
 const q=params.q?.trim().slice(0,100)??'';
 const category=categories.some(([key])=>key===params.needCategory)?params.needCategory:'';
 const claims=catalogKinds();
 const pattern=`%${q.replace(/[%_\\]/g,'\\$&')}%`;
 /** The matching products. A kind is checked against the real list first, so a made-up one in the address is ignored. */
 const find=async()=>{
 const productCategory=params.category&&(await claims).includes(params.category)?params.category:'';
 if(!q&&!category&&!productCategory)return {productCategory,rows:await wholeCatalog()};
 const [signalMatches,needMatches,footprintMatches,categoryMatches,productCategoryMatches]=await Promise.all([
  q?db.select({id:signals.projectId}).from(signals).where(or(ilike(signals.claim,pattern),ilike(signals.concept,pattern))):Promise.resolve([]),
  q?db.select({id:needItems.projectId}).from(needItems).where(or(ilike(needItems.excerpt,pattern),ilike(needItems.category,pattern),ilike(needItems.stance,pattern))):Promise.resolve([]),
  q?db.select({id:footprintObservations.projectId}).from(footprintObservations).where(or(ilike(footprintObservations.fact,pattern),ilike(footprintObservations.evidence,pattern))).limit(2000):Promise.resolve([]),
  category?db.select({id:needItems.projectId}).from(needItems).where(eq(needItems.category,category)):Promise.resolve([]),
  productCategory?db.select({id:signals.projectId}).from(signals).where(and(eq(signals.kind,'product-category'),eq(signals.claim,`CKBdapps category: ${productCategory}`))):Promise.resolve([]),
 ]);
 const signalIds=[...new Set([...signalMatches.map(x=>x.id),...needMatches.map(x=>x.id),...footprintMatches.map(x=>x.id)])];
 const categoryIds=[...new Set(categoryMatches.map(x=>x.id))];
 const productCategoryIds=[...new Set(productCategoryMatches.map(x=>x.id))];
 const searchCondition=q?or(ilike(projects.name,pattern),ilike(projects.description,pattern),...(signalIds.length?[inArray(projects.id,signalIds)]:[])):undefined;
 const categoryCondition=category?inArray(projects.id,categoryIds):undefined;
 const productCategoryCondition=productCategory?inArray(projects.id,productCategoryIds):undefined;
 return {productCategory,rows:(category&&categoryIds.length===0||productCategory&&productCategoryIds.length===0)?[]:await db.select().from(projects).where(and(qualifiedCatalogCondition(),searchCondition,categoryCondition,productCategoryCondition)).orderBy(asc(projects.name)).limit(300)};
 };
 // Only shown before the catalogue has been reviewed, so only fetched then.
 const showLeads=!qualifiedPreviewEnabled();
 const [productCategories,{productCategory,rows},{trials,products:listed},[pulseChecks,pulseBodies,repoLinks,projectLinks]]=await Promise.all([claims,find(),getCoveData(),
  showLeads?Promise.all([
  db.select({status:externalSourceSnapshots.status,checkedAt:externalSourceSnapshots.checkedAt}).from(externalSourceSnapshots).where(and(eq(externalSourceSnapshots.source,'ckb-pulse-state'),eq(externalSourceSnapshots.key,'state'))).orderBy(desc(externalSourceSnapshots.checkedAt)).limit(1),
  db.select().from(externalSourceSnapshots).where(and(eq(externalSourceSnapshots.source,'ckb-pulse-state'),eq(externalSourceSnapshots.key,'state'),eq(externalSourceSnapshots.status,'ok'))).orderBy(desc(externalSourceSnapshots.checkedAt)).limit(1),
  db.select({repository:projectRepositories.repository}).from(projectRepositories),db.select({repository:projects.repository}).from(projects),
  ]):Promise.resolve([[],[],[],[]] as const)]);
 let pulseState:ReturnType<typeof parsePulseState>|null=null;try{if(pulseBodies[0]?.raw)pulseState=parsePulseState(pulseBodies[0].raw)}catch{}
 const linkedPaths=new Set([...repoLinks.map(x=>githubRepoPath(x.repository)),...projectLinks.map(x=>x.repository?githubRepoPath(x.repository):null)].filter((x):x is string=>Boolean(x)));
 const [identityRows,logos]=await Promise.all([linkedPaths.size?db.select().from(externalSourceSnapshots).where(and(eq(externalSourceSnapshots.source,'github-repository-identity'),inArray(externalSourceSnapshots.key,[...linkedPaths]))).orderBy(desc(externalSourceSnapshots.checkedAt)):Promise.resolve([]),trialLogos([...rows.map(row=>row.id),...trials.map(trial=>trial.productId)])]);const seenAliases=new Set<string>();for(const row of identityRows){if(seenAliases.has(row.key))continue;seenAliases.add(row.key);if(row.status!=='ok'||!row.raw)continue;try{const identity=JSON.parse(row.raw) as {id?:unknown;full_name?:unknown};if(Number.isSafeInteger(identity.id)&&typeof identity.full_name==='string')linkedPaths.add(identity.full_name.toLowerCase())}catch{}}
 const pulseLeads=pulseState?.repos.filter(isCkbPulseLead).filter(repo=>!linkedPaths.has(repo.name.toLowerCase())).sort((a,b)=>(b.n24??0)-(a.n24??0)||a.name.localeCompare(b.name)).slice(0,9)??[];
 const pulseCheckStale=Boolean(pulseChecks[0]&&pulseChecks[0].status!=='ok'&&pulseChecks[0].status!=='not_modified');
 const openToTry=new Set(trials.map(trial=>trial.productId));
 // The ones you can try come first.
 const shelf=[...rows].sort((a,b)=>Number(openToTry.has(b.id))-Number(openToTry.has(a.id)));
 // Something open to try is never a dead end, even while its product waits to be reviewed: it leads to the trial, not to a product page.
 const unlisted=category||productCategory?[]:trials.filter((trial,index)=>!listed.some(product=>product.id===trial.productId)&&trials.findIndex(other=>other.productId===trial.productId)===index
  &&`${trial.name} ${trial.description}`.toLowerCase().includes(q.toLowerCase()));
 const filtered=Boolean(q||category||productCategory);
 return <div className="product-catalog">
  <section className="catalog-top">
   <div className="catalog-head"><h1>{filtered?<span aria-live="polite">{rows.length+unlisted.length} found</span>:<>{rows.length} things built on CKB</>}</h1><ExploreSwitch view="list"/></div>
   <CatalogFilters productCategories={productCategories} productCategory={productCategory ?? ''} query={q}/>
  </section>
  {shelf.length||unlisted.length?<div className="float-line">{unlisted.map(trial=><Link href={`/trials/rooms/${encodeURIComponent(trial.id)}`} className="float-item" data-open="true" key={trial.id}>
   <TrialMark name={trial.name} logo={logos.get(trial.productId)}/><h2>{trial.name}</h2><b>Open to try</b><p>{trial.description}</p>
  </Link>)}{shelf.map(project=><Link href={`/projects/${encodeURIComponent(project.id)}`} className="float-item" data-open={openToTry.has(project.id)} key={project.id}>
   <TrialMark name={project.name} logo={logos.get(project.id)}/><h2>{project.name}</h2>{openToTry.has(project.id)?<b>Open to try</b>:null}<p>{project.description}</p>
  </Link>)}</div>
   :<div className="catalog-empty"><h2>Nothing by that name.</h2><Link className="button secondary" href="/projects">Show everything</Link></div>}
  {!qualifiedPreviewEnabled()&&<section className="section"><div className="eyebrow">Pulse · repository discovery leads</div><h2>Tracked repositories without a product match</h2><p className="muted">These CKB-marked Pulse repositories are not yet linked to a canonical product. They are review leads only; activity does not prove functionality or adoption.</p>{pulseState?<p className="muted">Last successful Pulse state: {pulseState.now} · CKB Pulse source snapshot {pulseBodies[0]?.sourceRevision?.slice(0,12)??'unknown'}{pulseCheckStale?' · the latest check failed; this retained state may be stale.':''}</p>:<p className="muted">Pulse state is unavailable or not imported. Repository coverage is unknown.</p>}{pulseLeads.length?<div className="grid">{pulseLeads.map(lead=><article className="card" key={lead.name}><span className="tag">Pulse lead · product identity unresolved</span><h3>{lead.name}</h3><p>{lead.desc||'Pulse has no repository description.'}</p><p>{(lead.tags??[]).join(' · ')} · last event {lead.lastAt??'unknown'} ({lead.lastKind??'unknown'}).</p><a className="quiet" href={`https://github.com/${lead.name}`} rel="noreferrer">Inspect repository</a></article>)}</div>:pulseState?<p className="muted">No unlinked repository meets the CKB markers in this retained state. No missing product is inferred from that result.</p>:null}</section>}
 </div>;
}
