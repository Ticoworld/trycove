import {WorkspaceDialog} from '../workspace-dialog';
import {trialLogos} from '../trials/trial-media';
import {TrialMark} from '../trials/trial-visual';
import {LeadLine} from '../components/lead-line';
import {publicPageMetadata} from '../metadata';
import styles from './account.module.css';

export const metadata=publicPageMetadata(
 'For builders',
 'Manage access to your product, publish guided trials, and respond to feedback testers choose to share.',
);
import Link from 'next/link';
import {and,eq,isNull,or} from 'drizzle-orm';
import {reviewListingReport} from '../components/listing-report-actions';
import {ProductFields} from '../builder/product-fields';
import {registerProductAction} from '../builder/registry-actions';
import {authenticatedUser,ensureProfile,isOrganizer} from '../../lib/authorization';
import {authConfigured} from '../../lib/neon-auth';
import {db} from '../../lib/db';
import {listingReports,ownershipClaims,projectMemberships,projects} from '../../lib/schema';
import {listTrialDrafts} from '../../lib/trials/trial-packs';
import {bootstrapOrganizer,githubLogin} from './actions';
import {PendingButton} from '../organizer/trial-packs/pending-button';
import {ActionForm} from './action-form';
import {claimAction,verifyAction,reviewAction,revokeAction,maintainerAction,logoutAction} from './feedback';

export const dynamic='force-dynamic';

function claimStatus(status:string,expired:boolean) {
  if(status==='pending'&&expired)return 'Verification request expired';
  if(status==='pending')return 'Waiting for verification';
  if(status==='approved')return 'Product access granted';
  if(status==='rejected')return 'Request declined';
  if(status==='revoked')return 'Product access removed';
  return 'Expired';
}

export default async function Account({searchParams}:{searchParams:Promise<{error?:string;project?:string;claim?:string;notice?:string}>}) {
  const [query,user]=await Promise.all([searchParams,authenticatedUser()]);
  if(!user)return <div className={styles.welcome}>
    <section className={styles.pitch}>
      <h1>Let strangers try what you built.</h1>
      <p>List it, write a few steps, and read what real people tell you. It’s free, and your app stays where it is. All you need is a public link to it.</p>
      {query.error&&<p role="alert">{query.error==='signin'?'Sign-in did not finish. Please try again.':'We could not sign you out. Please try again.'}</p>}
      {authConfigured()&&process.env.TRYCOVE_PUBLIC_URL?<form action={githubLogin} className={styles.signin}><PendingButton label="Continue with GitHub" pendingLabel="Opening GitHub…"/><small>GitHub only signs you in, and later lets you prove a repository is yours.</small></form>:<p>Sign-in isn’t set up here yet.</p>}
      <Link className="quiet" href="/trials">Just want to try things?</Link>
    </section>
    <LeadLine className={styles.after} label="How it works" marks={[
      {id:'list',label:'List your product'},
      {id:'write',label:'Write the steps'},
      {id:'share',label:'Send the link'},
      {id:'read',label:'Read what happened'},
    ]}/>
  </div>;

  await ensureProfile(user.id);
  const organizer=await isOrganizer(user.id);
  const [memberships,claims,allProducts]=await Promise.all([
    db.select({id:projects.id,name:projects.name,role:projectMemberships.role,state:projects.registryState,repository:projects.repository}).from(projectMemberships)
      .innerJoin(projects,eq(projectMemberships.projectId,projects.id)).where(eq(projectMemberships.userId,user.id)),
    db.select().from(ownershipClaims).where(or(eq(ownershipClaims.userId,user.id),organizer?or(eq(ownershipClaims.status,'pending'),eq(ownershipClaims.status,'approved')):undefined)),
    db.select({id:projects.id,name:projects.name}).from(projects).where(and(isNull(projects.registryState),eq(projects.moderationHidden,false))).orderBy(projects.name),
  ]);
  const productIds=memberships.map(project=>project.id);
  const [rooms,logos]=await Promise.all([listTrialDrafts(productIds),trialLogos(productIds)]);
  const ownedIds=new Set(memberships.map(project=>project.id));
  const claimableProjects=allProducts.filter(project=>!ownedIds.has(project.id));
  const ownClaims=claims.filter(claim=>claim.userId===user.id);
  const reviewClaims=organizer?claims.filter(claim=>claim.status==='pending'&&claim.userId!==user.id):[];
  const reports=organizer?await db.select({report:listingReports, name:projects.name}).from(listingReports)
    .innerJoin(projects,eq(projects.id,listingReports.projectId)).where(isNull(listingReports.reviewedAt))
    .orderBy(listingReports.createdAt).limit(50):[];

  return <div>
    <div className="work-top"><h1>Your products</h1>
      <div className="bar">
        <WorkspaceDialog label="Add a product" look="button">
          <ActionForm action={registerProductAction} className="stack">
            <ProductFields/>
            <small className="form-note">Only you see it until you publish it.</small><PendingButton label="Save product" pendingLabel="Saving…"/>
          </ActionForm>
        </WorkspaceDialog>
        <WorkspaceDialog label="Claim a listing">
          <div className="stack"><p>We check that the repository is yours, or ask an organizer. Then you can edit it.</p>
            {claimableProjects.length?<ActionForm action={claimAction} className="stack"><label>Product listing
              <select name="projectId" defaultValue={query.project??''} required><option value="">Choose a product</option>{claimableProjects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}</select>
            </label><PendingButton label="Continue to verification" pendingLabel="Checking repository…"/></ActionForm>:<p>All listed products are already in your workspace.</p>}
          </div>
        </WorkspaceDialog>
        <WorkspaceDialog label="Account">
          <ActionForm action={logoutAction}><PendingButton label="Sign out" pendingLabel="Signing out…" secondary/></ActionForm>
          {memberships.filter(project=>project.role==='owner').map(project=><ActionForm key={project.id} action={maintainerAction} className="card stack">
            <h3>Manage access for {project.name}</h3><input type="hidden" name="projectId" value={project.id}/>
            <label>Maintainer account ID <input name="userId" required/></label>
            <label>Action <select name="operation"><option value="add">Add a maintainer</option><option value="remove">Remove a maintainer</option></select></label>
            <PendingButton label="Save access" pendingLabel="Saving…"/></ActionForm>)}
        </WorkspaceDialog>
      </div>
    </div>
    {query.notice&&<p className="message" role="status">{query.notice==='verified'?'Product access was verified.':query.notice==='claim'?'Your verification request has started. Follow the instructions below.':'Changes saved.'}</p>}
    {query.error&&<p className="message" role="alert">We could not complete that account action. Check the details and try again.</p>}

    {!memberships.length?<div className={styles.water}><div className={styles.empty}><h2>Nothing in the water yet</h2><p>Add a product, or claim one we already list.</p>
      {!claimableProjects.length&&<p>No product listings are available to request.</p>}
    </div></div>:<div className={styles.water}>{memberships.map(project=>{
      const productRooms=rooms.filter(room=>room.definition.product.id===project.id);
      const live=productRooms.filter(room=>room.pack.state==='published').length;
      const drafts=productRooms.filter(room=>room.pack.state==='draft'||room.pack.latestVersion!==room.pack.publishedVersion).length;
      const paused=productRooms.filter(room=>room.pack.state==='paused').length;
      return <article className={styles.product} key={project.id}><TrialMark name={project.name} logo={logos.get(project.id)}/>
        <h2>{project.name}</h2>
        <p>{project.state==='draft'&&'Not public yet. '}{productRooms.length?`${[live&&`${live} live`,drafts&&`${drafts} draft`,paused&&`${paused} paused`].filter(Boolean).join(' · ')} ${productRooms.length===1?'trial':'trials'}`:'No trials yet'}{project.role==='owner'?'':' · You help maintain it'}</p>
        <Link className="button secondary" href={'/builder/'+encodeURIComponent(project.id)}>Open</Link></article>;
    })}</div>}

    {!!ownClaims.length&&<section className="work-area" aria-labelledby="account-ownership-heading">
      <h2 id="account-ownership-heading">Your access requests</h2>
      <div>{ownClaims.map(claim=>{
        const managed=memberships.find(project=>project.id===claim.projectId);
        const productName=managed?.name??allProducts.find(project=>project.id===claim.projectId)?.name??'Product listing';
        const expired=claim.expiresAt<=new Date();
        return <article className="item" key={claim.id}>
          <div><span className={`trial-status status-${claim.status}`}>{managed?.state&&claim.status==='approved'?'Repository verified':managed?.state&&claim.status==='revoked'?'Verification removed':claimStatus(claim.status,expired)}</span><h3>{productName}</h3>
            <p>{claim.repository}</p>
            {claim.status==='pending'&&claim.method==='review'&&<small>An organizer needs to review this request. Edit access is not available yet.</small>}
            {claim.status==='pending'&&expired&&<small>This request expired. Start a new verification request if you still need access.</small>}
          </div>
          {claim.status==='pending'&&!expired&&claim.method==='organization'&&claim.userId===user.id&&<ActionForm action={verifyAction} className="stack">
            <p>Place this code in <code>.trycove-ownership</code> on the repository’s default branch before {claim.expiresAt.toLocaleString()}.</p>
            <code>{claim.id}</code><input type="hidden" name="claimId" value={claim.id}/>
            <PendingButton label="Verify repository file" pendingLabel="Checking…"/>
          </ActionForm>}
          {claim.status==='pending'&&!expired&&claim.method==='personal'&&claim.userId===user.id&&<ActionForm action={verifyAction}>
            <p>Trycove found a matching public repository for your GitHub account.</p><input type="hidden" name="claimId" value={claim.id}/>
            <PendingButton label="Verify repository ownership" pendingLabel="Verifying…"/>
          </ActionForm>}
          {organizer&&claim.status==='pending'&&claim.userId!==user.id&&<ActionForm action={reviewAction} className="stack">
            <input type="hidden" name="claimId" value={claim.id}/><label>Review decision
              <select name="decision"><option value="rejected">Decline request</option><option value="approved">Grant product access</option></select></label>
            <label>Evidence and reason<textarea name="detail" minLength={10} maxLength={2000} required/></label>
            <PendingButton label="Save review" pendingLabel="Saving…"/></ActionForm>}
          {organizer&&claim.status==='approved'&&<ActionForm action={revokeAction} className="stack">
            <input type="hidden" name="claimId" value={claim.id}/><label>Reason for removing product access<textarea name="detail" minLength={10} maxLength={2000} required/></label>
            <PendingButton label="Remove access" pendingLabel="Removing…" secondary/></ActionForm>}
        </article>;
      })}</div>
    </section>}

    {organizer&&!!reviewClaims.length&&<WorkspaceDialog label="Organizer review queue" buttonLabel={`Review ${reviewClaims.length} access request${reviewClaims.length===1?'':'s'}`}>
      {reviewClaims.map(claim=><article className="card stack" key={claim.id}><h3>{allProducts.find(project=>project.id===claim.projectId)?.name??'Product listing'}</h3>
        <p>{claim.repository} · {claim.method==='review'?'Manual review required':'Repository verification pending'}</p>
        <ActionForm action={reviewAction} className="stack"><input type="hidden" name="claimId" value={claim.id}/>
          <label>Review decision <select name="decision"><option value="rejected">Decline request</option><option value="approved">Grant product access</option></select></label>
          <label>Evidence and reason<textarea name="detail" minLength={10} maxLength={2000} required/></label><PendingButton label="Save review" pendingLabel="Saving…"/></ActionForm>
      </article>)}
    </WorkspaceDialog>}
    {organizer&&<section className="work-area"><h2>Flagged listings</h2>
      {reports.length===0&&<p>Nothing to review.</p>}
      {reports.map(({report,name})=><article key={report.id} className="stack">
        <h3><Link href={report.trialId?`/trials/rooms/${report.trialId}`:`/projects/${encodeURIComponent(report.projectId)}`}>{name}{report.trialId?` · ${report.trialId}`:''}</Link></h3>
        <p><strong>{({spam:'Spam',impersonation:'Pretends to be someone else','unsafe-link':'Unsafe link',other:'Other'} as Record<string,string>)[report.reason]??report.reason}</strong>{report.detail&&` · ${report.detail}`}</p>
        <form action={reviewListingReport} className="stack narrow-form">
          <input type="hidden" name="id" value={report.id}/>
          <label>Decision <select name="decision"><option value="dismiss">Dismiss report</option><option value="hide">Hide {report.trialId?'trial':'product and its trials'}</option></select></label>
          <PendingButton label="Save decision" pendingLabel="Saving…"/>
        </form>
      </article>)}
    </section>}
    {!organizer&&process.env.TRYCOVE_BOOTSTRAP_ORGANIZER_ID===user.id&&<form action={bootstrapOrganizer}><PendingButton label="Activate configured organizer access" pendingLabel="Activating…" secondary/></form>}
  </div>;
}
