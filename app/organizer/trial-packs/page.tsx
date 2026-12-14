import {randomUUID} from 'node:crypto';
import {authenticatedUser,checkProjectPermission,checkTrialDraftPermission} from '../../../lib/authorization';
import {notFound,redirect} from 'next/navigation';
import Link from 'next/link';
import {db} from '../../../lib/db';
import {asc,eq} from 'drizzle-orm';
import {evidence,opportunities,projects,trialPacks} from '../../../lib/schema';
import {hasOrganizerSession} from '../../../lib/organizer-auth';
import {readPackVersion} from '../../../lib/trials/trial-packs';
import {changeState} from './actions';
import {TrialPackEditor,type Draft} from './editor';
import {PendingButton} from './pending-button';
import {CloseTrial} from './close-trial';
import {TrialPreview} from './trial-preview';
import {CopyLinkButton} from '../../trials/copy-link-button';
import {ORGANIZER_REQUEST_VERIFICATION,PENDING_REQUEST_VERIFICATION} from '../../../lib/trials/room-definitions';
import {deriveTrialTitle} from '../../../lib/trials/trial-title';
import './workspace.css';

export const dynamic = 'force-dynamic';
const path = '/organizer/trial-packs';
const empty: Draft = {
  id:'',productId:'',description:'',request:{kind:'builder-declared',text:''},
  application:{name:'',url:'',network:'',version:''},prerequisites:[],
  safety:['Never share passwords, recovery phrases, or private keys. Use test data and stop if a step asks for sensitive information.'],
  tasks:[{id:'task-1',title:'',instructions:'',observe:[]}],
};
function slugStem(value:string) {
  const stem=value.normalize('NFKD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,61).replace(/-+$/g,'')||'trial';
  return `${stem}-trial-${randomUUID().slice(0,8)}`;
}
function httpsWebsite(value?:string|null) {
  if(!value)return '';
  try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:''}catch{return ''}
}
type PackState={state:string;latestVersion:number;publishedVersion:number|null};
function status(pack:PackState):{label:string;tone:'live'|'draft'|'paused'|'closed'|'pending'} {
  if(pack.state==='paused')return {label:'Paused',tone:'paused'};
  if(pack.state==='closed')return {label:'Closed',tone:'closed'};
  if(pack.state==='published')return pack.latestVersion===pack.publishedVersion?{label:'Live',tone:'live'}:{label:'Live · edits unpublished',tone:'pending'};
  return {label:'Draft',tone:'draft'};
}
function Chip({pack}:{pack:PackState}){const s=status(pack);return <span className={`tw-chip tw-chip-${s.tone}`}>{s.label}</span>}

function Art() {
  return <svg className="tw-art" viewBox="0 0 220 160" aria-hidden="true" fill="none" stroke="#29263b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M30 128c30 12 130 12 160 0" /><rect x="52" y="34" width="104" height="84" rx="8" fill="#fffaf0"/>
    <path d="M70 58h50M70 74h68M70 90h38" /><circle cx="76" cy="58" r="0"/>
    <path d="M142 112l44-62 14 10-44 62-18 6z" fill="#f8cb61"/><path d="M184 50l-6-8 10-8 12 8-6 8"/>
    <path d="M44 28l8 10M30 52l12 2M160 20l-6 12" stroke="#e56554"/>
  </svg>;
}

export default async function TrialWorkspace({searchParams}: {searchParams:Promise<{room?:string;error?:string;project?:string;workflow?:string;notice?:string;edit?:string;new?:string}>}) {
  const organizer=await hasOrganizerSession();
  const {room,error,project,workflow,notice,edit,new:isNew}=await searchParams;
  const builderContext=workflow==='builder';
  if(builderContext&&!project)notFound();

  let canPublish=organizer;
  let hasMembership=organizer;
  if(builderContext) {
    const user=await authenticatedUser();
    if(!user)redirect('/account');
    try{await checkTrialDraftPermission(db,user.id,project!)}catch{notFound()}
    hasMembership=await checkProjectPermission(db,user.id,project!,'edit').then(()=>true,()=>false);
    canPublish=false;
    try{await checkProjectPermission(db,user.id,project!,'publish');canPublish=true}catch{/* Maintainers can save drafts. */}
  } else if(!organizer) {
    const user=await authenticatedUser();
    if(!user)redirect(project?'/account':'/organizer?return='+encodeURIComponent(path));
    if(!project)notFound();
    try{await checkProjectPermission(db,user.id,project,'edit');hasMembership=true}catch{notFound()}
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
  const visible=versions.filter(item=>!project||item.definition.product.id===project)
    .sort((a,b)=>b.pack.latestVersion-a.pack.latestVersion);
  const selected=visible.find(item=>item.pack.id===room);
  if(room&&!selected)notFound();
  const definition=selected?.definition??null;
  const source=sources.find(item=>item.productId===definition?.product.id&&item.opportunityId===definition?.problemMap?.opportunityId&&
    (definition?.request?item.url===definition.request.sourceUrl&&item.claim===definition.request.text&&item.revision===(definition.request.revision??null):item.url===definition?.problemMap?.sourceUrl));
  const editable:Draft|null=definition&&{
    id:definition.id,productId:definition.product.id,title:definition.title??deriveTrialTitle(definition.description,definition.product.name),description:definition.description??'',
    request:(definition.request?.kind==='externally-sourced'||(!definition.request&&definition.problemMap))
      ?{kind:'externally-sourced',evidenceId:source?.id??0}
      :{kind:'builder-declared',text:definition.request?.text??''},
    application:definition.application,preparedResource:definition.preparedResource,prerequisites:definition.prerequisites??[],
    safety:definition.safety,tasks:definition.tasks,testingMode:definition.testingMode,
  };
  const scope=project?`project=${encodeURIComponent(project)}${builderContext?'&workflow=builder':''}`:'';
  const href=(extra='')=>{const query=[extra,scope].filter(Boolean).join('&');return path+(query?'?'+query:'')};
  const listHref=href();
  const latestProductRoom=project?visible[0]?.definition:undefined;
  const createDraft:Draft={...empty,id:scopedProduct?slugStem(scopedProduct.name):'',productId:project??'',
    application:latestProductRoom?{...latestProductRoom.application}:{name:scopedProduct?.name??'',url:httpsWebsite(scopedProduct?.website),network:'',version:''}};
  const scopedSources=project?sources.filter(item=>item.productId===project):sources;

  const mode=selected?(edit==='1'&&selected.pack.state!=='closed'?'edit':'trial'):isNew==='1'?'new':'list';
  const message=error||(notice?(notice==='saved'?'Draft saved.':notice==='verify'?'You can prepare your draft now. Verify ownership in your account before publishing.':notice==='verified'?'Ownership verified. You can now publish your trial.':'Trial status updated.'):'');
  const titleOf=(def:{title?:string;description?:string;product:{name:string}})=>def.title ?? deriveTrialTitle(def.description,def.product.name);

  return <section className="tw" data-mode={mode}>
    <nav className="tw-crumbs" aria-label="Breadcrumb">
      {project&&(hasMembership?<Link href={'/builder/'+encodeURIComponent(project)}>{scopedProduct?.name??'Product'}</Link>:<Link href="/account">Verify product access</Link>)}
      {project&&<span aria-hidden="true">/</span>}
      {mode==='list'?<span aria-current="page">Trials</span>:<Link href={listHref}>Trials</Link>}
      {mode==='new'&&<><span aria-hidden="true">/</span><span aria-current="page">New trial</span></>}
      {selected&&definition&&<><span aria-hidden="true">/</span>{mode==='edit'
        ?<Link href={href('room='+encodeURIComponent(selected.pack.id))}>{titleOf(definition)}</Link>:<span aria-current="page">{titleOf(definition)}</span>}</>}
      {mode==='edit'&&<><span aria-hidden="true">/</span><span aria-current="page">Edit</span></>}
    </nav>

    {message&&<div className={error?'tw-banner tw-banner-error':'tw-banner'} role={error?'alert':'status'}>{message}</div>}

    {mode==='list'&&<>
      <header className="tw-head">
        <div><h1>{scopedProduct?`${scopedProduct.name} trials`:'Trials'}</h1>
          <p>Guided tests of real apps.</p></div>
        <Link className="tw-btn tw-btn-primary" href={href('new=1')}>New trial</Link>
      </header>
      {visible.length===0?<div className="tw-empty"><Art/><h2>No trials yet</h2>
        <p>Pick an app, write the steps, publish.</p>
        <Link className="tw-btn tw-btn-primary" href={href('new=1')}>Create the first trial</Link></div>
      :(['Needs attention','Live','Paused and closed'] as const).map(group=>{
        const rows=visible.filter(({pack})=>{
          const tone=status(pack).tone;
          return group==='Needs attention'?tone==='draft'||tone==='pending':group==='Live'?tone==='live':tone==='paused'||tone==='closed';
        });
        if(!rows.length)return null;
        return <section className="tw-group" key={group} aria-label={group}>
          <h2>{group}<span>{rows.length}</span></h2>
          <ul className="tw-list">{rows.map(({pack,definition:def})=><li key={pack.id}>
            <Link href={href('room='+encodeURIComponent(pack.id))} className="tw-row-link">
              <span className="tw-badge" aria-hidden="true" style={{background:['#f8cb61','#a6d4c5','#f4b39e','#d5bce9'][def.product.name.charCodeAt(0)%4]}}>{def.product.name.charAt(0).toUpperCase()}</span><span className="tw-row-main"><strong>{titleOf(def)}</strong>
                <small>{def.product.name} · {def.application.name} · {def.tasks.length} step{def.tasks.length===1?'':'s'}</small></span>
              <Chip pack={pack}/>
              <span className="tw-row-ver">{pack.latestVersion===pack.publishedVersion?`v${pack.latestVersion}`:`draft v${pack.latestVersion}${pack.publishedVersion?` · live v${pack.publishedVersion}`:''}`}</span>
              <span className="tw-row-go" aria-hidden="true">→</span>
            </Link></li>)}</ul>
        </section>;
      })}
    </>}

    {mode==='new'&&<>
      <header className="tw-head tw-head-compact"><div><h1>New trial</h1>
        <p>Saved as a private draft until you publish.</p></div></header>
      <TrialPackEditor key={'new/'+(project??'all')} initial={createDraft} products={products} sources={scopedSources}
        editing={false} scopedProduct={project} builderContext={builderContext} verifiedWorkspace={hasMembership} managementHref={listHref} closeHref={listHref}/>
    </>}

    {mode==='edit'&&selected&&definition&&<>
      <header className="tw-head tw-head-compact"><div><h1>Edit trial</h1>
        <p>Saving makes draft v{selected.pack.latestVersion+1}. Testers keep the live version until you publish.</p></div></header>
      <TrialPackEditor key={selected.pack.id+'/'+selected.pack.latestVersion} initial={editable??{...empty,productId:definition.product.id}}
        products={products.length?products:[{id:definition.product.id,name:definition.product.name}]} sources={scopedSources}
        editing scopedProduct={definition.product.id} builderContext={builderContext} verifiedWorkspace={hasMembership} managementHref={listHref}
        closeHref={href('room='+encodeURIComponent(selected.pack.id))}/>
    </>}

    {mode==='trial'&&selected&&definition&&(()=>{
      const {pack}=selected;
      const live=pack.publishedVersion!==null;
      const unpublished=pack.state==='draft'||pack.state==='paused'||pack.latestVersion!==pack.publishedVersion;
      const testerPath=`/trials/rooms/${encodeURIComponent(pack.id)}`;
      const request=definition.request;
      return <>
        <header className="tw-head">
          <div><div className="tw-head-meta"><Chip pack={pack}/><span>{definition.product.name}</span></div>
            <h1>{titleOf(definition)}</h1></div>
          {pack.state!=='closed'&&<Link className="tw-btn" href={href('room='+encodeURIComponent(pack.id)+'&edit=1')}>Edit trial</Link>}
        </header>
        <div className="tw-trial">
          <TrialPreview label="What testers see" hideTitle model={{
            product:definition.product.name,title:definition.title,summary:definition.description??'',app:definition.application,
            request:request?{text:request.text,note:request.kind==='externally-sourced'
              ?'Public source request. Product team participation has not been confirmed.'
              :request.verification===ORGANIZER_REQUEST_VERIFICATION
                ?'Entered by a Trycove organizer. The product team has not confirmed this request.'
                :request.verification===PENDING_REQUEST_VERIFICATION
                ?'Entered while ownership verification was pending. The product team has not confirmed this request.'
                :'Entered through the product workspace. Independent confirmation has not been recorded.',sourceUrl:request.sourceUrl}:undefined,
            prerequisites:definition.prerequisites??[],safety:definition.safety,tasks:definition.tasks,
            access:definition.preparedResource?.description}}/>
          <aside className="tw-panel" aria-label="Status and actions">
            <section>
              <h2>Status</h2>
              <p className="tw-status-line"><Chip pack={pack}/></p>
              <dl>
                <div><dt>Draft</dt><dd>v{pack.latestVersion}</dd></div>
                <div><dt>Live to testers</dt><dd>{live?`v${pack.publishedVersion}`:'Not published'}</dd></div>
              </dl>
              {pack.state==='closed'&&<p className="tw-quiet">Closed.</p>}
              {canPublish&&pack.state!=='closed'&&<div className="tw-actions">
                {unpublished&&<form action={changeState}><input type="hidden" name="id" value={pack.id}/><input type="hidden" name="version" value={pack.latestVersion}/><input type="hidden" name="project" value={project??''}/><input type="hidden" name="workflow" value={builderContext?'builder':'organizer'}/><input type="hidden" name="state" value="published"/>
                  <PendingButton label={pack.state==='paused'&&pack.latestVersion===pack.publishedVersion?'Resume for new testers':pack.state==='draft'?'Publish trial':'Publish these changes'} pendingLabel="Publishing…"/></form>}
                {pack.state==='published'&&<form action={changeState}><input type="hidden" name="id" value={pack.id}/><input type="hidden" name="version" value={pack.latestVersion}/><input type="hidden" name="project" value={project??''}/><input type="hidden" name="workflow" value={builderContext?'builder':'organizer'}/><input type="hidden" name="state" value="paused"/>
                  <PendingButton label="Pause new testers" pendingLabel="Pausing…" secondary/></form>}
              </div>}
              {!canPublish&&pack.state!=='closed'&&<p className="tw-quiet">Publishing requires verified owner access.</p>}
            </section>
            {live&&<section>
              <h2>Tester link</h2>
              <p className="tw-link-line"><Link href={testerPath} target="_blank">{testerPath}</Link></p>
              <div className="tw-actions"><CopyLinkButton href={testerPath} label="Copy tester link"/><Link className="tw-btn tw-btn-quiet" href={testerPath} target="_blank">Open ↗</Link></div>
            </section>}
            <section>
              <h2>Check the app</h2>
              
              <a className="tw-btn tw-btn-quiet" href={definition.application.url} target="_blank" rel="noreferrer">Open {definition.application.name} ↗</a>
              {request?.sourceUrl&&<p><a className="source" href={request.sourceUrl} target="_blank" rel="noreferrer">Original public request ↗</a></p>}
            </section>
            {canPublish&&pack.state!=='closed'&&<section className="tw-danger"><CloseTrial id={pack.id} version={pack.latestVersion} project={project??''} workflow={builderContext?'builder':'organizer'}/></section>}
          </aside>
        </div>
      </>;
    })()}
  </section>;
}
