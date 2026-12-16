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
    return {tasks,trial:typeof id==='string'&&typeof version==='string'?id+' v'+version:undefined};
  } catch {return {tasks:[]}}
}
function declarationLabel(kind:string) {
  return kind==='testing-need'?'Testing request':kind==='product-need'?'Product need':'Capability';
}
function trialState(pack:{state:string;latestVersion:number;publishedVersion:number|null}) {
  if(pack.state==='published')return pack.latestVersion===pack.publishedVersion?'Live':'Live · draft changes not published';
  if(pack.state==='paused')return 'Paused · no new testers';
  if(pack.state==='closed')return 'Closed';
  return 'Draft';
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
  const trialManagement=`/organizer/trial-packs?project=${encodeURIComponent(id)}&workflow=builder`;

  return <section className="section stack builder-workspace final-page builder-experience">
    <div className="builder-workspace-heading">
      <Link className="trial-back-link" href="/account">← My products</Link>
      <h1>{product.name} workspace</h1>
      <p className="lead">Create trials for this product, see what testers shared, and decide what to do next.</p>
      <div className="builder-primary-actions">
        <Link className="button" href={trialManagement}>Create a trial</Link>
        <a className="button secondary" href="#builder-feedback">Go to feedback</a>
        {(!product.registryState||product.registryState==='published')&&<Link className="builder-text-link" href={'/projects/'+encodeURIComponent(id)}>Open Product Passport</Link>}
      </div>
    </div>

    {product.registryState&&<section className="card stack">
      <h2>Product listing</h2>
      <p>{product.moderationHidden?'Hidden by an organizer.':product.registryState==='draft'?'Private draft. Publish to appear in Explore and the Problem Map.':'Published in Explore and the Problem Map.'}</p>
      {owner&&!product.moderationHidden&&<>
        <ActionForm key={product.observedAt.toISOString()} action={updateProductAction} className="stack">
          <input type="hidden" name="projectId" value={id}/>
          <input type="hidden" name="operation" value={product.registryState==='published'?'save':'publish'}/>
          <ProductFields product={product}/>
          <PendingButton label={product.registryState==='published'?'Save listing changes':'Publish product'} pendingLabel="Saving…"/>
        </ActionForm>
        {product.registryState==='published'&&<ActionForm action={updateProductAction}>
          <input type="hidden" name="projectId" value={id}/><input type="hidden" name="operation" value="unpublish"/>
          <p>Unpublishing hides this listing and its trials from new visitors. Existing private sessions retain their links.</p>
          <PendingButton label="Unpublish product" pendingLabel="Unpublishing…" secondary/>
        </ActionForm>}
        {verified?<p>Repository ownership verified.</p>:product.repository&&<ActionForm action={claimAction}>
          <input type="hidden" name="projectId" value={id}/>
          <PendingButton label="Verify repository ownership (optional)" pendingLabel="Checking repository…" secondary/>
        </ActionForm>}
      </>}
    </section>}

    {owner&&pudgeFundingEnabled()&&<PudgePools projectId={id} rooms={productRooms.map(({pack,definition})=>({
      id:pack.id,version:pack.state==='published'?pack.publishedVersion:null,label:definition.application.name,
    }))}/>}
    {owner&&process.env.TRYCOVE_COORDINATED_TRIALS==='1'&&<CoordinationPanel project={id} user={user.id}
      rooms={productRooms.map(({pack,definition})=>({id:pack.id,name:definition.application.name,live:pack.state==='published'}))}/>}
    <section className="builder-section" aria-labelledby="builder-trials-heading">
      <div className="builder-section-heading"><div><h2 id="builder-trials-heading">Your trials</h2>
        <p>{productRooms.length?`${liveCount} live · ${draftCount} drafted · ${pausedCount} paused`: 'Your first saved trial will appear here.'}</p></div>
        <Link className="button secondary" href={trialManagement}>Manage trials</Link>
      </div>
      {productRooms.length?<div className="builder-trial-list">{productRooms.map(({pack,definition})=>{
        const status=trialState(pack);
        const testerHref=`/trials/rooms/${encodeURIComponent(pack.id)}`;
        const next=pack.state==='draft'?'Next: review and publish this draft.':pack.state==='paused'?'Next: edit the trial or resume new testers.':pack.state==='published'&&pack.latestVersion!==pack.publishedVersion?'Next: review and publish your draft changes.':pack.state==='published'?'Next: share the tester link or pause new testers.':'This trial is closed.';
        return <article className="builder-trial-card" key={pack.id}>
          <div className="builder-trial-copy"><span className={`trial-status status-${pack.state}`}>{status}</span><h3>{definition.application.name}</h3>
            <p>{definition.description}</p><small>{definition.tasks.length} {definition.tasks.length===1?'step':'steps'} · {definition.application.network} · {next}</small>
          </div>
          <div className="builder-trial-actions"><Link className="button secondary" href={`${trialManagement}&room=${encodeURIComponent(pack.id)}`}>Manage trial</Link>
            {pack.publishedVersion!==null&&<><Link className="builder-text-link" href={testerHref} target="_blank">Open tester link ↗</Link><CopyLinkButton href={testerHref} label="Copy tester link"/></>}
          </div>
        </article>;
      })}</div>:<div className="builder-empty"><h3>Start with a public app or demo</h3><p>Add one clear testing step, save a draft, then publish when you’re ready.</p><Link className="button" href={trialManagement}>Create your first trial</Link></div>}
    </section>

    <section className="builder-section" aria-labelledby="builder-needs-heading">
      <div className="builder-section-heading"><div><h2 id="builder-needs-heading">Product needs and capabilities</h2>
        <p>Share what would help your team or what your product already makes possible.</p></div>
        <WorkspaceDialog label="Add a product need or capability"><ProductNeedForm projectId={id}/></WorkspaceDialog>
      </div>
      {items.length?<div className="builder-declarations">{items.map(item=><article className="builder-declaration" key={item.id}>
        <span className="declaration-type">{declarationLabel(item.kind)}</span><p>{item.content}</p>
        {item.prerequisites&&<small>Helpful context: {item.prerequisites}</small>}
        <WorkspaceDialog label={`Edit ${declarationLabel(item.kind).toLowerCase()}`}><ProductNeedForm projectId={id} previous={item}/></WorkspaceDialog>
      </article>)}</div>:<div className="builder-empty builder-empty-compact"><p>No product needs or capabilities have been shared yet.</p>
        <WorkspaceDialog label="Add a product need or capability"><ProductNeedForm projectId={id}/></WorkspaceDialog>
      </div>}
    </section>

    <section className="builder-section builder-feedback-section" id="builder-feedback" aria-labelledby="builder-feedback-heading">
      <div className="builder-section-heading"><div><h2 id="builder-feedback-heading">Feedback and responses</h2>
        <p>Only reports a tester chose to share appear here. Session notes and identities remain private.</p></div>
        <Link className="builder-text-link" href="/results">Browse shared results</Link>
      </div>
      {!reports.length&&!historical.length&&<div className="builder-empty"><h3>No shared feedback yet</h3><p>Publish a trial and invite testers. A tester can choose which notes to share after their session.</p></div>}
      {!!reports.length&&<div className="builder-feedback-list">{reports.map(report=>{
        const {tasks,trial}=reportTasks(report.content);
        const reportResponses=responses.filter(response=>response.reportId===report.id);
        return <article className="builder-feedback-card" key={report.id}>
          <div className="builder-feedback-header"><div><span className="feedback-source-tag">Tester-shared observation</span><h3>Trial report · {report.createdAt.toISOString().slice(0,10)}</h3>{trial&&<p>{trial}</p>}</div>
            <Link className="builder-text-link" href={'/share/'+report.token}>Read full report ↗</Link>
          </div>
          {tasks.length?<ol className="builder-feedback-outcomes">{tasks.map((task,index)=><li key={index}>
            <strong>{task.task}</strong><span>{task.outcome}</span>
            {task.expected&&<p><strong>Expected</strong> {task.expected}</p>}
            {task.note&&<p><strong>Actual</strong> {task.note}</p>}
            {task.failureEvidence&&<p><strong>Failure evidence</strong> {task.failureEvidence}</p>}
          </li>)}</ol>:<p>The report details are not available. Open the full report to review the tester-approved copy.</p>}
          <p className="builder-feedback-evidence">These are self-reported observations. Tester identity and participation have not been independently verified.</p>
          {!!reportResponses.length&&<div className="builder-response-history"><h4>Replies saved in this workspace</h4><ol>{reportResponses.map(reply=><li key={reply.id}>
            <strong>{reply.createdAt.toISOString().slice(0,10)}</strong><p>{reply.note}</p><small>Private to the product workspace · tester not contacted</small>
          </li>)}</ol></div>}
          <BuilderFeedbackReply projectId={id} reportId={report.id}/>
        </article>;
      })}</div>}
      {!!historical.length&&<div className="builder-historical-feedback"><h3>Historical imports</h3><p>These approved exports were imported from earlier work. They are separate from new tester-submitted observations.</p>
        <div className="builder-historical-list">{historical.map(record=><article key={record.sha256}>
          <div><span className="feedback-source-tag">Imported historical export</span><p>Imported {record.importedAt.toISOString().slice(0,10)}</p><code>SHA-256 · {record.sha256}</code></div>
          <WorkspaceDialog label="Inspect historical imported export"><pre className="historical-export">{record.exportJson}</pre></WorkspaceDialog>
        </article>)}</div>
      </div>}
    </section>

    {!!resourceRooms.length&&<section className="builder-section" aria-labelledby="builder-access-heading">
      <div className="builder-section-heading"><div><h2 id="builder-access-heading">Test access</h2>
        <p>Manage time-limited access only for trials that need it. Regular public apps and demos do not need this setup.</p></div></div>
      {resourceRooms.map(({pack,definition,published})=>{
        const visibleDefinition=published?.preparedResource?published:definition;
        const versionNumbers=[...new Set([pack.publishedVersion,pack.latestVersion].filter((version):version is number=>version!==null))];
        return <details className="builder-access-room" key={pack.id}><summary>{visibleDefinition.application.name} · {statusLabelForResource(pack.state)}</summary>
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
  </section>;
}

function statusLabelForResource(state:string) {
  return state==='published'?'live':state==='paused'?'paused':state==='closed'?'closed':'draft';
}
