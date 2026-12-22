import {TrailBar} from '../../components/trail-bar';
import {WorkspaceDialog} from '../../workspace-dialog';
import Link from 'next/link';
import {notFound,redirect} from 'next/navigation';
import {and,asc,desc,eq,inArray,isNull} from 'drizzle-orm';
import {authenticatedUser,checkProjectPermission} from '../../../lib/authorization';
import {db} from '../../../lib/db';
import {declarations} from '../../../lib/declarations';
import {followUps,handoffReports,historicalFeedback,ownershipClaims,preparedResources,projects} from '../../../lib/schema';
import {ActionForm} from '../../account/action-form';
import {claimAction} from '../../account/feedback';
import {PendingButton} from '../../organizer/trial-packs/pending-button';
import {ProductFields} from '../product-fields';
import {updateProductAction} from '../registry-actions';
import {listTrialDrafts} from '../../../lib/trials/trial-packs';
import {ORGANIZER_REQUEST_VERIFICATION} from '../../../lib/trials/room-definitions';
import {BuilderFeedbackReply,ProductNeedForm} from './builder-forms';
import {PreparedResourcesPanel} from './prepared-resources-panel';
import {PudgePools} from '../pudge-panel';
import {CoordinationPanel} from '../coordination-panel';
import {pudgeFundingEnabled} from '../../../lib/trials/pudge-funding';
import {trialLogos} from '../../trials/trial-media';
import {TrialMark} from '../../trials/trial-visual';
import {CopyLinkButton} from '../../trials/copy-link-button';

export const dynamic='force-dynamic';

type SummaryTask={task:string;outcome:string;note?:string;expected?:string;failureEvidence?:string};
function reportTasks(content:string):{tasks:SummaryTask[]; trial?:string} {
  try {
    const parsed=JSON.parse(content) as {tasks?:unknown;taskSet?:{id?:unknown;version?:unknown}};
    if(!Array.isArray(parsed.tasks))return {tasks:[]};
    const tasks=parsed.tasks.flatMap(value=>{
      if(!value||typeof value!=='object')return [];
      const item=value as Record<string,unknown>;
      if(typeof item.task!=='string'||typeof item.outcome!=='string')return [];
      return [{task:item.task,outcome:item.outcome,
        note:typeof item.note==='string'?item.note:undefined,
        expected:typeof item.expected==='string'?item.expected:undefined,
        failureEvidence:typeof item.failureEvidence==='string'?item.failureEvidence:undefined}];
    });
    const {id,version}=parsed.taskSet??{};
    return {tasks,trial:typeof id==='string'?id:undefined};
  } catch {return {tasks:[]}}
}
function declarationLabel(kind:string) {
  return kind==='testing-need'?'Testing request':kind==='product-need'?'Product need':'Capability';
}
function trialState(pack:{state:string;latestVersion:number;publishedVersion:number|null}) {
  if(pack.state==='published')return pack.latestVersion===pack.publishedVersion?'Live':'Live, with changes waiting';
  if(pack.state==='paused')return 'Paused';
  if(pack.state==='closed')return 'Closed';
  return 'Draft';
}

export async function generateMetadata({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  const [product]=await db.select({name:projects.name}).from(projects).where(eq(projects.id,id)).limit(1);
  return {title:product?.name??'Your product',robots:{index:false,follow:false}};
}

export default async function BuilderWorkspace({params}:{params:Promise<{id:string}>}) {
  const [{id},user]=await Promise.all([params,authenticatedUser()]);
  if(!user)redirect('/account');
  try{await checkProjectPermission(db,user.id,id,'edit')}catch{notFound()}
  const [[product],items,reports,historical,roomVersions]=await Promise.all([
    db.select().from(projects).where(eq(projects.id,id)),
    declarations(id),
    db.select({id:handoffReports.id,token:handoffReports.shareToken,createdAt:handoffReports.createdAt,content:handoffReports.content})
      .from(handoffReports).where(and(eq(handoffReports.projectId,id),eq(handoffReports.kind,'feedback'),isNull(handoffReports.revokedAt)))
      .orderBy(desc(handoffReports.createdAt)),
    db.select().from(historicalFeedback).where(eq(historicalFeedback.projectId,id)).orderBy(desc(historicalFeedback.importedAt)),
    listTrialDrafts([id]),
  ]);
  if(!product)notFound();
  const owner=await checkProjectPermission(db,user.id,id,'publish').then(()=>true,()=>false);
  const [verified]=product.registryState&&product.repository?await db.select({id:ownershipClaims.id}).from(ownershipClaims)
    .where(and(eq(ownershipClaims.projectId,id),eq(ownershipClaims.repository,product.repository),eq(ownershipClaims.status,'approved'))).limit(1):[];
  const productRooms=roomVersions.sort((a,b)=>b.pack.latestVersion-a.pack.latestVersion);
  const resourceRooms=productRooms.filter(room=>!!room.definition.preparedResource||!!room.published?.preparedResource);
  const resourceRows=resourceRooms.length?await db.select().from(preparedResources).where(inArray(preparedResources.packId,resourceRooms.map(room=>room.pack.id))):[];
  const responses=reports.length?await db.select({id:followUps.id,reportId:followUps.handoffReportId,note:followUps.note,createdAt:followUps.createdAt})
    .from(followUps).where(and(inArray(followUps.handoffReportId,reports.map(report=>report.id)),eq(followUps.kind,'builder-responded')))
    .orderBy(asc(followUps.createdAt),asc(followUps.id)):[];
  const liveCount=productRooms.filter(room=>room.pack.state==='published').length;
  const draftCount=productRooms.filter(room=>room.pack.state==='draft'||room.pack.latestVersion!==room.pack.publishedVersion).length;
  const pausedCount=productRooms.filter(room=>room.pack.state==='paused').length;
  const logos=await trialLogos([id]);
  const trialManagement=`/organizer/trial-packs?project=${encodeURIComponent(id)}&workflow=builder`;

  const resources=resourceRooms.length>0,funding=owner&&pudgeFundingEnabled(),pairs=owner&&process.env.TRYCOVE_COORDINATED_TRIALS==='1';
  return <><TrailBar href="/account">your products</TrailBar><div>
    <div className="work-top">
      
      <div className="work-name"><TrialMark name={product.name} logo={logos.get(id)}/><h1>{product.name}</h1></div>
      <div className="bar">
        <Link className="button" href={trialManagement}>Write a trial</Link>
        {(!product.registryState||product.registryState==='published')&&<Link className="button secondary" href={'/projects/'+encodeURIComponent(id)}>Public page</Link>}
      </div>
    </div>

    <div className="work">
    <nav className="work-nav" aria-label="Workspace sections">
      <a href="#trials">Trials <span>{productRooms.length}</span></a>
      <a href="#builder-feedback">Feedback <span>{reports.length+historical.length}</span></a>
      <a href="#needs">Needs and offers <span>{items.length}</span></a>
      {product.registryState&&<a href="#listing">Listing</a>}
      {resources&&<a href="#access">Test access</a>}
      {(funding||pairs)&&productRooms.length>0&&<a href="#funding">Extra tools</a>}
    </nav>
    <div>
    <section className="work-area" id="trials" aria-labelledby="builder-trials-heading">
      <div className="work-head"><div><h2 id="builder-trials-heading">Trials</h2>
        <p>{productRooms.length?`${liveCount} live, ${draftCount} in draft, ${pausedCount} paused.`: 'None yet.'}</p></div>
        {productRooms.length>0&&<Link className="button secondary" href={trialManagement}>Manage trials</Link>}
      </div>
      {productRooms.length?<div>{productRooms.map(({pack,definition})=>{
        const status=trialState(pack);
        const testerHref=`/trials/rooms/${encodeURIComponent(pack.id)}`;
        const next=pack.state==='draft'?'Ready to publish?':pack.state==='paused'?'Resume it when you’re ready.':pack.state==='published'&&pack.latestVersion!==pack.publishedVersion?'You have changes to publish.':pack.state==='published'?'Share the link.':'';
        return <article className="item" key={pack.id}>
          <div><span className={`trial-status status-${pack.state}`}>{status}</span><h3>{definition.description}</h3>
            <p>{definition.tasks.length} {definition.tasks.length===1?'step':'steps'}. {next}</p>
          </div>
          <div className="bar"><Link className="button secondary" href={`${trialManagement}&room=${encodeURIComponent(pack.id)}`}>Manage</Link>
            {pack.publishedVersion!==null&&<><Link className="quiet" href={testerHref} target="_blank">Preview</Link><CopyLinkButton href={testerHref} label="Copy link"/></>}
          </div>
        </article>;
      })}</div>:<div className="idle"><p>One link and one clear step is enough.</p></div>}
    </section>

    <section className="work-area" id="needs" aria-labelledby="builder-needs-heading">
      <div className="work-head"><div><h2 id="builder-needs-heading">Needs and offers</h2></div>
        <WorkspaceDialog label="Add a need or offer"><ProductNeedForm projectId={id}/></WorkspaceDialog>
      </div>
      {items.length?<div>{items.map(item=><article className="item" key={item.id}>
        <div><span className="declaration-type">{declarationLabel(item.kind)}</span><p>{item.content}</p>
        {item.prerequisites&&<small>Helpful context: {item.prerequisites}</small>}</div>
        <WorkspaceDialog label={`Edit ${declarationLabel(item.kind).toLowerCase()}`}><ProductNeedForm projectId={id} previous={item}/></WorkspaceDialog>
      </article>)}</div>:<div className="idle"><p>What would help you? What can others use?</p>
      </div>}
    </section>

    <section className="work-area" id="builder-feedback" aria-labelledby="builder-feedback-heading">
      <div className="work-head"><div><h2 id="builder-feedback-heading">Feedback</h2>
        <p>You see what testers choose to share.</p></div>
        <Link className="quiet" href="/results">All reports</Link>
      </div>
      {!reports.length&&!historical.length&&<div className="idle"><p>Nothing yet. Send someone your trial link.</p></div>}
      {!!reports.length&&<div className="stack">{reports.map(report=>{
        const {tasks,trial}=reportTasks(report.content);
        const trialName=productRooms.find(room=>room.pack.id===trial)?.definition.description;
        const reportResponses=responses.filter(response=>response.reportId===report.id);
        return <article className="report" key={report.id}>
          <header><div><span className="feedback-source-tag">Shared by a tester</span><h3>{report.createdAt.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})}</h3>{trialName&&<p>{trialName}</p>}</div>
            <Link className="quiet" href={'/share/'+report.token}>Read it all</Link>
          </header>
          {tasks.length?<ol>{tasks.map((task,index)=><li key={index} data-ok={task.outcome==='It worked'||undefined}>
            <strong>{task.task}</strong><span>{task.outcome}</span>
            {task.note&&<p>“{task.note}”</p>}
            {task.failureEvidence&&<p><strong>What they saw</strong> {task.failureEvidence}</p>}
            {task.expected&&<p><strong>Should happen</strong> {task.expected}</p>}
          </li>)}</ol>:<p>Open the report to read it.</p>}
          <p>One person’s account. We don’t check who they are.</p>
          {!!reportResponses.length&&<div><h4>Your notes</h4><ol>{reportResponses.map(reply=><li key={reply.id}>
            <strong>{reply.createdAt.toISOString().slice(0,10)}</strong><p>{reply.note}</p><small>Only your team sees this. The tester isn’t told.</small>
          </li>)}</ol></div>}
          <BuilderFeedbackReply projectId={id} reportId={report.id}/>
        </article>;
      })}</div>}
      {!!historical.length&&<div className="stack"><h3>Historical imports</h3><p>These approved exports were imported from earlier work. They are separate from new tester-submitted observations.</p>
        <div>{historical.map(record=><article className="item" key={record.sha256}>
          <div><span className="feedback-source-tag">Imported historical export</span><p>Imported {record.importedAt.toISOString().slice(0,10)}</p><code>SHA-256 · {record.sha256}</code></div>
          <WorkspaceDialog label="Inspect historical imported export"><pre>{record.exportJson}</pre></WorkspaceDialog>
        </article>)}</div>
      </div>}
    </section>

    {!!resourceRooms.length&&<section className="work-area" id="access" aria-labelledby="builder-access-heading">
      <div className="work-head"><div><h2 id="builder-access-heading">Test access</h2>
        <p>Only for trials that need a login or test identity.</p></div></div>
      {resourceRooms.map(({pack,definition,published})=>{
        const visibleDefinition=published?.preparedResource?published:definition;
        const versionNumbers=[...new Set([pack.publishedVersion,pack.latestVersion].filter((version):version is number=>version!==null))];
        return <details className="stack" key={pack.id}><summary>{visibleDefinition.application.name} · {statusLabelForResource(pack.state)}</summary>
          <p>{pack.publishedVersion?`Published trial version ${pack.publishedVersion}${pack.state==='published'?' · accepting new testers':' · not accepting new testers'}`:'This trial has not been published.'}</p>
          {pack.latestVersion!==pack.publishedVersion&&<p>Draft version {pack.latestVersion}. The published trial continues to use version {pack.publishedVersion}.</p>}
          {versionNumbers.map(version=>{
            const versionDefinition=version===pack.latestVersion?definition:published;
            if(!versionDefinition?.preparedResource)return null;
            const versionResources=resourceRows.filter(resource=>resource.packId===pack.id&&resource.packVersion===version);
            return <PreparedResourcesPanel key={version} projectId={id} packId={pack.id} packVersion={version}
              versionLabel={version===pack.publishedVersion?'Published v'+version:'Draft v'+version}
              integrated={!!versionDefinition.preparedResource.applicationId}
              resources={versionResources.map(resource=>({...resource,expiresAt:resource.expiresAt?.toISOString()??null}))}/>;
          })}
          {!definition.preparedResource&&<p>The current draft uses the public application directly. Existing access remains available for sessions on the published version.</p>}
        </details>;
      })}
    </section>}
    {product.registryState&&<section className="work-area" id="listing">
      <h2>Listing</h2>
      <p>{product.moderationHidden?'Hidden by an organizer.':product.registryState==='draft'?'Only you can see it. Publish it when it’s ready.':'Public. Anyone can find it.'}</p>
      {owner&&!product.moderationHidden&&<>
        <ActionForm key={product.observedAt.toISOString()} action={updateProductAction} className="stack">
          <input type="hidden" name="projectId" value={id}/>
          <input type="hidden" name="operation" value={product.registryState==='published'?'save':'publish'}/>
          <ProductFields product={product}/>
          <PendingButton label={product.registryState==='published'?'Save listing changes':'Publish product'} pendingLabel="Saving…"/>
        </ActionForm>
        <div className="listing-more">
        {verified?<p>GitHub repository proven yours.</p>:product.repository&&<ActionForm action={claimAction} className="stack">
          <input type="hidden" name="projectId" value={id}/>
          <p>Optional: prove the GitHub repository is yours.</p>
          <PendingButton label="Prove it’s mine" pendingLabel="Checking GitHub…" secondary/>
        </ActionForm>}
        {product.registryState==='published'&&<ActionForm action={updateProductAction} className="stack">
          <input type="hidden" name="projectId" value={id}/><input type="hidden" name="operation" value="unpublish"/>
          <p>Unpublish to hide it and its trials from new visitors. People already in a trial keep their link.</p>
          <PendingButton label="Unpublish" pendingLabel="Unpublishing…" secondary/>
        </ActionForm>}
        </div>
      </>}
    </section>}
    {(funding||pairs)&&productRooms.length>0&&<section className="work-area" id="funding">
    {funding&&<PudgePools projectId={id} rooms={productRooms.map(({pack,definition})=>({
      id:pack.id,version:pack.state==='published'?pack.publishedVersion:null,label:definition.application.name,
    }))}/>}
    {pairs&&<CoordinationPanel project={id} user={user.id}
      rooms={productRooms.map(({pack,definition})=>({id:pack.id,name:definition.application.name,live:pack.state==='published'}))}/>}
    </section>}
    </div></div>
  </div></>;
}

function statusLabelForResource(state:string) {
  return state==='published'?'live':state==='paused'?'paused':state==='closed'?'closed':'draft';
}
