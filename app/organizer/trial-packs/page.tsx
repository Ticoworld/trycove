import {randomUUID} from 'node:crypto';
import {WorkspaceDialog} from '../../workspace-dialog';
import {authenticatedUser,checkProjectPermission} from '../../../lib/authorization';
import {notFound,redirect} from 'next/navigation';
import Link from 'next/link';
import {db} from '../../../lib/db';
import {asc,eq} from 'drizzle-orm';
import {evidence,opportunities,projects,trialPacks} from '../../../lib/schema';
import {hasOrganizerSession} from '../../../lib/organizer-auth';
import {readPackVersion} from '../../../lib/trials/trial-packs';
import {DraftActionState,changeState} from './actions';
import {TrialPackEditor,type Draft} from './editor';
import {PendingButton} from './pending-button';
import {CopyLinkButton} from '../../trials/copy-link-button';
import {ORGANIZER_REQUEST_VERIFICATION} from '../../../lib/trials/room-definitions';

export const dynamic = 'force-dynamic';
const path = '/organizer/trial-packs';
const empty: Draft = {
  id:'',productId:'',description:'',request:{kind:'builder-declared',text:''},
  application:{name:'',url:'',network:'',version:''},prerequisites:[],
  safety:['Never share passwords, recovery phrases, or private keys. Use test data and stop if a step asks for sensitive information.'],
  tasks:[{id:'task-1',title:'',instructions:'',observe:[]}],
};
function slugStem(value:string) {
  const stem=value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,61).replace(/-+$/g,'')||'trial';
  return `${stem}-trial-${randomUUID().slice(0,8)}`;
}
function httpsWebsite(value?:string|null) {
  if(!value)return '';
  try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:''}catch{return ''}
}
function statusLabel(pack:{state:string;latestVersion:number;publishedVersion:number|null}) {
  if(pack.state==='paused')return 'Paused · no new testers';
  if(pack.state==='closed')return 'Closed';
  if(pack.state==='published')return pack.latestVersion===pack.publishedVersion?'Live':'Live · draft changes not published';
  return 'Draft';
}

export default async function TrialPackOrganizer({searchParams}: {searchParams:Promise<{room?:string;error?:string;project?:string;workflow?:string;notice?:string}>}) {
  const organizer=await hasOrganizerSession();
  const {room,error,project,workflow,notice}=await searchParams;
  const builderContext=workflow==='builder';
  if(builderContext&&!project)notFound();

  let canPublish=organizer;
  if(builderContext) {
    const user=await authenticatedUser();
    if(!user)redirect('/account');
    try{await checkProjectPermission(db,user.id,project!,'edit')}catch{notFound()}
    canPublish=false;
    try{await checkProjectPermission(db,user.id,project!,'publish');canPublish=true}catch{/* Maintainers can save drafts. */}
  } else if(!organizer) {
    const user=await authenticatedUser();
    if(!user)redirect(project?'/account':'/organizer?return='+encodeURIComponent(path));
    if(!project)notFound();
    try{await checkProjectPermission(db,user.id,project,'edit')}catch{notFound()}
    try{await checkProjectPermission(db,user.id,project,'publish');canPublish=true}catch{canPublish=false}
  }

  const [allPacks,allProducts,sources]=await Promise.all([
    db.select().from(trialPacks).orderBy(trialPacks.id),
    db.select({id:projects.id,name:projects.name,website:projects.website}).from(projects).orderBy(asc(projects.name)),
    db.select({id:evidence.id,productId:opportunities.projectA,claim:evidence.claim,url:evidence.sourceUrl,revision:evidence.revision,opportunityId:opportunities.id})
      .from(evidence).innerJoin(opportunities,eq(evidence.opportunityId,opportunities.id))
      .where(eq(opportunities.kind,'user-testing')).orderBy(evidence.id),
  ]);
  const scopedProduct=project?allProducts.find(item=>item.id===project):undefined;
  if(project&&!scopedProduct)notFound();
  const products=project?allProducts.filter(item=>item.id===project):organizer?allProducts:[];
  const versions=await Promise.all(allPacks.map(async pack=>({pack,definition:await readPackVersion(pack.id,pack.latestVersion)})));
  const visible=versions.filter(item=>!project||item.definition.product.id===project);
  const packs=visible.map(item=>item.pack);
  const selected= packs.find(item=>item.id===room);
  if(room&&!selected)notFound();
  const definition=visible.find(item=>item.pack.id===room)?.definition??null;
  const source=sources.find(item=>item.productId===definition?.product.id&&item.opportunityId===definition?.problemMap?.opportunityId&&
    (definition?.request?item.url===definition.request.sourceUrl&&item.claim===definition.request.text&&item.revision===(definition.request.revision??null):item.url===definition?.problemMap?.sourceUrl));
  const editable:Draft|null=definition&&{
    id:definition.id,productId:definition.product.id,description:definition.description??'',
    request:(definition.request?.kind==='externally-sourced'||(!definition.request&&definition.problemMap))
      ?{kind:'externally-sourced',evidenceId:source?.id??0}
      :{kind:'builder-declared',text:definition.request?.text??''},
    application:definition.application,preparedResource:definition.preparedResource,prerequisites:definition.prerequisites??[],
    safety:definition.safety,tasks:definition.tasks,testingMode:definition.testingMode,
  };
  const routeScope=project?`?project=${encodeURIComponent(project)}${builderContext?'&workflow=builder':''}`:'';
  const managementHref=path+routeScope;
  const createHref=path+routeScope;
  const productRooms=visible.filter(item=>!project||item.definition.product.id===project)
    .sort((a,b)=>b.pack.latestVersion-a.pack.latestVersion);
  const latestProductRoom=productRooms[0]?.definition;
  const createDraft:Draft={...empty,id:scopedProduct?slugStem(scopedProduct.name):'',productId:project??'',
    application:latestProductRoom?{...latestProductRoom.application}:{name:scopedProduct?.name??'',url:httpsWebsite(scopedProduct?.website),network:'',version:''}};
  const current=selected&&definition?{pack:selected,definition}:null;

  return <section className="section stack trial-management final-page">
    <div className="trial-management-heading">
      {project&&<Link className="trial-back-link" href={'/builder/'+encodeURIComponent(project)}>← {scopedProduct?.name??'Product'} workspace</Link>}
      <h1>{scopedProduct?`${scopedProduct.name} trials`:'Manage trials'}</h1>
      <p className="lead">Create a clear testing guide, save it as a draft, and publish it when it is ready.</p>
    </div>

    {(error||notice)&&<div className={error?'trial-page-message error':'trial-page-message'} role={error?'alert':'status'}>
      {error|| (notice==='saved'?'Draft saved. Review it below before publishing.':'Trial status updated.')}
    </div>}

    <section className="trial-create-section" aria-labelledby="trial-create-heading">
      <div className="trial-section-heading"><div><h2 id="trial-create-heading">Create a trial</h2>
        <p>{current?'Start another trial for this product.':'A public app or demo is enough to get started.'}</p></div>
        {current&&<Link className="button" href={createHref}>Create a trial</Link>}
      </div>
      {!current&&<TrialPackEditor key={'new/'+(project??'all')} initial={createDraft} products={products} sources={project?sources.filter(item=>item.productId===project):sources}
        editing={false} scopedProduct={project} builderContext={builderContext} managementHref={managementHref}/>}
    </section>

    <section className="trial-list-section" aria-labelledby="trial-list-heading">
      <div className="trial-section-heading"><div><h2 id="trial-list-heading">Your trials</h2>
        <p>See which trials are live, still drafts, or paused.</p></div></div>
      {packs.length ? <div className="trial-management-list">{productRooms.map(({pack,definition:roomDefinition})=>
        <article className="trial-management-card" key={pack.id}>
          <div className="trial-management-card-main"><div><span className={`trial-status status-${pack.state}`}>{statusLabel(pack)}</span>
            <h3>{roomDefinition.description || roomDefinition.product.name}</h3>
            <p>{roomDefinition.product.name} · {roomDefinition.application.name} · {pack.latestVersion===pack.publishedVersion?'Version '+pack.latestVersion:`Draft v${pack.latestVersion}${pack.publishedVersion?` · live v${pack.publishedVersion}`:''}`}</p>
          </div><Link className="button secondary" href={`${path}?room=${encodeURIComponent(pack.id)}${routeScope?routeScope.replace(/^\?/,'&'):''}`}>Manage trial</Link></div>
        </article>)}
      </div> : <div className="trial-empty"><h3>No trials yet</h3><p>Your first trial will appear here after you save it as a draft.</p></div>}
    </section>

    {current&&<section className="trial-detail-section" aria-labelledby="selected-trial-heading">
      <div className="trial-section-heading"><div><h2 id="selected-trial-heading">Review this trial</h2>
        <p>{statusLabel(current.pack)} · Draft version {current.pack.latestVersion}{current.pack.publishedVersion!==null?` · Published version ${current.pack.publishedVersion}`:''}</p></div>
        {current.pack.publishedVersion!==null&&<div className="trial-tester-link"><Link href={`/trials/rooms/${encodeURIComponent(current.pack.id)}`} target="_blank">Open tester link ↗</Link>
          <CopyLinkButton href={`/trials/rooms/${encodeURIComponent(current.pack.id)}`} label="Copy tester link"/></div>}
      </div>
      <article className="trial-review-card">
        <h3>{current.definition.product.name}</h3>
        <p>{current.definition.description}</p>
        <p><strong>{current.definition.application.name}</strong> · {current.definition.application.network} · {current.definition.application.version}</p>
        <p><a className="source" href={current.definition.application.url} target="_blank" rel="noreferrer">Check application link ↗</a></p>
        {current.definition.request&&<section className="trial-request-summary"><h4>Testing request</h4><p>{current.definition.request.text}</p>
          <small>{current.definition.request.kind==='externally-sourced'
            ? 'Public source request. Product team participation has not been confirmed.'
            : current.definition.request.verification===ORGANIZER_REQUEST_VERIFICATION
              ? 'Entered by a Trycove organizer. The product team has not confirmed this request.'
              : 'Entered through the product workspace. Independent confirmation has not been recorded.'}</small>
          {current.definition.request.sourceUrl&&<p><a className="source" href={current.definition.request.sourceUrl} target="_blank" rel="noreferrer">Open public source ↗</a></p>}
        </section>}
        <h4>Steps testers will follow</h4><ol>{current.definition.tasks.map(task=><li key={task.id}><strong>{task.title}</strong><p>{task.instructions}</p><ul>{task.observe.map((item,index)=><li key={index}>{item}</li>)}</ul></li>)}</ol>
        {!!current.definition.prerequisites?.length&&<><h4>What testers need</h4><ul>{current.definition.prerequisites.map((item,index)=><li key={index}>{item}</li>)}</ul></>}
        <details className="trial-safety-details"><summary>Safety instructions</summary><ul>{current.definition.safety.map((item,index)=><li key={index}>{item}</li>)}</ul></details>
        {canPublish&&current.pack.state!=='closed'&&<div className="trial-actions">
          {(current.pack.state==='draft'||current.pack.state==='paused'||current.pack.latestVersion!==current.pack.publishedVersion)&&
            <form action={changeState}><input type="hidden" name="id" value={current.pack.id}/><input type="hidden" name="version" value={current.pack.latestVersion}/><input type="hidden" name="project" value={project??''}/><input type="hidden" name="workflow" value={builderContext?'builder':'organizer'}/><input type="hidden" name="state" value="published"/><PendingButton label={current.pack.state==='paused'&&current.pack.latestVersion===current.pack.publishedVersion?'Resume new testers':'Publish this version'} pendingLabel="Updating trial…"/></form>}
          {current.pack.state==='published'&&<form action={changeState}><input type="hidden" name="id" value={current.pack.id}/><input type="hidden" name="version" value={current.pack.latestVersion}/><input type="hidden" name="project" value={project??''}/><input type="hidden" name="workflow" value={builderContext?'builder':'organizer'}/><input type="hidden" name="state" value="paused"/><PendingButton label="Pause new testers" pendingLabel="Pausing trial…" secondary/></form>}
          <WorkspaceDialog label="Edit this trial"><TrialPackEditor key={current.pack.id+'/'+current.pack.latestVersion} initial={editable??{...empty,productId:current.definition.product.id}}
            products={products.length?products:[{id:current.definition.product.id,name:current.definition.product.name}]} sources={project?sources.filter(item=>item.productId===project):sources}
            editing scopedProduct={current.definition.product.id} builderContext={builderContext} managementHref={managementHref}/></WorkspaceDialog>
          <details className="trial-more-actions"><summary>More trial actions</summary><form action={changeState}>
            <input type="hidden" name="id" value={current.pack.id}/><input type="hidden" name="version" value={current.pack.latestVersion}/><input type="hidden" name="project" value={project??''}/><input type="hidden" name="workflow" value={builderContext?'builder':'organizer'}/><input type="hidden" name="state" value="closed"/>
            <p>Closing a trial is permanent and prevents new sessions from starting.</p><PendingButton label="Close this trial" pendingLabel="Closing trial…" secondary/>
          </form></details>
        </div>}
      </article>
    </section>}
  </section>;
}
