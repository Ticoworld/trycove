import {WorkspaceDialog} from '../workspace-dialog';
import {trialLogos} from '../trials/trial-media';
import {TrialMark} from '../trials/trial-visual';
import {publicPageMetadata} from '../metadata';

export const metadata=publicPageMetadata(
 'For builders',
 'Manage access to your product, publish guided trials, and respond to feedback testers choose to share.',
);
import Link from 'next/link';
import {desc,eq,or} from 'drizzle-orm';
import {authenticatedUser,ensureProfile,isOrganizer} from '../../lib/authorization';
import {authConfigured} from '../../lib/neon-auth';
import {db} from '../../lib/db';
import {guidedTrialSessions,ownershipClaims,projectMemberships,projects,trialPacks,trialParticipations} from '../../lib/schema';
import {readPackVersion} from '../../lib/trials/trial-packs';
import {qualifiedCatalogCondition} from '../../lib/qualified-map';
import {bootstrapOrganizer,githubLogin} from './actions';
import {PendingButton} from '../organizer/trial-packs/pending-button';
import {ActionForm} from './action-form';
import {introduceAction,claimAction,verifyAction,reviewAction,revokeAction,maintainerAction,logoutAction} from './feedback';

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
if(!user)return <section className="section account-entry"><div className="account-entry-copy"><h1>Prepare a guided trial for your app.</h1>
    <p>Sign in to manage product access, publish guided tasks, and review feedback testers choose to share.</p>
    <svg className="account-art" viewBox="0 0 280 100" aria-hidden="true"><path d="M10 72 C55 10 90 100 142 50 S230 20 270 42" fill="none" stroke="#29263b" strokeWidth="3" strokeDasharray="5 7"/><circle cx="10" cy="72" r="9" fill="#f8cb61" stroke="#29263b" strokeWidth="3"/><circle cx="142" cy="50" r="9" fill="#fb907d" stroke="#29263b" strokeWidth="3"/><circle cx="270" cy="42" r="9" fill="#a6d4c5" stroke="#29263b" strokeWidth="3"/></svg></div>
    <div className="card stack account-entry-card"><h2>Sign in to Trycove</h2>
      {query.error&&<p role="alert">{query.error==='signin'?'Sign-in did not finish. Please try again.':'We could not sign you out. Please try again.'}</p>}
      {authConfigured()&&process.env.TRYCOVE_PUBLIC_URL?<form action={githubLogin}><PendingButton label="Continue with GitHub" pendingLabel="Opening GitHub…"/></form>:<p>GitHub sign-in is not configured right now.</p>}
      <Link href="/trials">Explore trials as a guest</Link>
    </div>
  </section>;

  await ensureProfile(user.id);
  const organizer=await isOrganizer(user.id);
  const [memberships,claims,allProducts,packs,participations,publicProducts]=await Promise.all([
    db.select({id:projects.id,name:projects.name,role:projectMemberships.role}).from(projectMemberships)
      .innerJoin(projects,eq(projectMemberships.projectId,projects.id)).where(eq(projectMemberships.userId,user.id)),
    db.select().from(ownershipClaims).where(or(eq(ownershipClaims.userId,user.id),organizer?or(eq(ownershipClaims.status,'pending'),eq(ownershipClaims.status,'approved')):undefined)),
    db.select({id:projects.id,name:projects.name}).from(projects).orderBy(projects.name),
    db.select().from(trialPacks),
    db.select({session:guidedTrialSessions,productName:projects.name}).from(trialParticipations)
      .innerJoin(guidedTrialSessions,eq(trialParticipations.sessionId,guidedTrialSessions.id))
      .innerJoin(projects,eq(guidedTrialSessions.productId,projects.id))
      .where(eq(trialParticipations.userId,user.id)).orderBy(desc(guidedTrialSessions.startedAt)),
    db.select({id:projects.id}).from(projects).where(qualifiedCatalogCondition()),
  ]);
  const rooms=await Promise.all(packs.map(async pack=>({pack,definition:await readPackVersion(pack.id,pack.latestVersion)})));
  const logos=await trialLogos(memberships.map(project=>project.id));
  const ownedIds=new Set(memberships.map(project=>project.id));
  const ownClaims=claims.filter(claim=>claim.userId===user.id);
  const ownIntroductions=new Set(ownClaims.map(claim=>claim.projectId));
  const publicProductIds=new Set(publicProducts.map(project=>project.id));
  const claimableProjects=allProducts.filter(project=>!ownedIds.has(project.id)&&(publicProductIds.has(project.id)||ownIntroductions.has(project.id)));
  const reviewClaims=organizer?claims.filter(claim=>claim.status==='pending'&&claim.userId!==user.id):[];

  return <section className="section stack account-workspace final-page">
    <div className="account-workspace-heading"><h1>My products</h1>
      <p>Choose a product to create a trial and follow up on feedback.</p>
      <div className="builder-primary-actions">
        <WorkspaceDialog label="Request product access" buttonLabel="Add a product">
          <div className="card stack ownership-request-form"><h2>Request access to a product listing</h2>
            <p>Trycove will check the linked public repository or send the request to an organizer. Edit access starts only after verification.</p>
            {claimableProjects.length?<ActionForm action={claimAction} className="stack"><label>Product listing
              <select name="projectId" defaultValue={query.project??''} required><option value="">Choose a product</option>{claimableProjects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}</select>
            </label><PendingButton label="Continue to verification" pendingLabel="Checking repository…"/></ActionForm>:<p>All listed products are already in your workspace.</p>}
            <h3>Product not listed?</h3>
            <p>Add a public product or GitHub link. Verify ownership before publishing a trial.</p>
            <ActionForm action={introduceAction} className="stack">
              <label>Product name <input name="name" required maxLength={100}/></label>
              <label>Product or GitHub link <input name="repository" type="url" required placeholder="https://example.com"/></label>
              <PendingButton label="Continue" pendingLabel="Preparing verification…"/>
            </ActionForm>
          </div>
        </WorkspaceDialog>
        <WorkspaceDialog label="Account settings" buttonLabel="Account settings">
          <ActionForm action={logoutAction}><PendingButton label="Sign out" pendingLabel="Signing out…" secondary/></ActionForm>
          {memberships.filter(project=>project.role==='owner').map(project=><ActionForm key={project.id} action={maintainerAction} className="card stack">
            <h3>Manage access for {project.name}</h3><input type="hidden" name="projectId" value={project.id}/>
            <label>Maintainer account ID <input name="userId" required/></label>
            <label>Action <select name="operation"><option value="add">Add a maintainer</option><option value="remove">Remove a maintainer</option></select></label>
            <PendingButton label="Save access" pendingLabel="Saving…"/></ActionForm>)}
        </WorkspaceDialog>
      </div>
    </div>
    {query.notice&&<p className="account-notice" role="status">{query.notice==='verified'?'Product access was verified.':query.notice==='claim'?'Your verification request has started. Follow the instructions below.':'Changes saved.'}</p>}
    {query.error&&<p className="account-error" role="alert">We could not complete that account action. Check the details and try again.</p>}

    {!memberships.length?<div className="builder-empty"><h2>No products in your workspace yet</h2><p>Add your product or request access to an existing listing to create a trial. Choose <strong>Add a product</strong> above to begin.</p>
      {!claimableProjects.length&&<p>No product listings are available to request.</p>}
    </div>:<div className="workspace-products">{memberships.map(project=>{
      const productRooms=rooms.filter(room=>room.definition.product.id===project.id);
      const live=productRooms.filter(room=>room.pack.state==='published').length;
      const drafts=productRooms.filter(room=>room.pack.state==='draft'||room.pack.latestVersion!==room.pack.publishedVersion).length;
      const paused=productRooms.filter(room=>room.pack.state==='paused').length;
      return <article className="workspace-product" key={project.id}><TrialMark name={project.name} logo={logos.get(project.id)}/><div>
        <h2>{project.name}</h2><p>{project.role==='owner'?'Product owner':'Maintainer'} · {live} live · {drafts} drafted · {paused} paused</p>
      </div><Link className="button" href={'/builder/'+encodeURIComponent(project.id)}>Open product workspace</Link></article>;
    })}</div>}

    {!!participations.length&&<section className="account-ownership-section" aria-labelledby="account-trials-heading">
      <h2 id="account-trials-heading">Saved trials</h2>
      <p>Only you can see these saved sessions. Opening a session requires the browser that holds its private access token.</p>
      {participations.map(({session,productName})=><article className="account-claim-card" key={session.id}>
        <div><h3>{productName}</h3><p>{session.completedAt?'Completed':'In progress'} · {session.startedAt.toISOString().slice(0,10)}</p></div>
        <Link href={`/trials/rooms/${encodeURIComponent(session.packId)}/sessions/${encodeURIComponent(session.id)}`}>Open session</Link>
      </article>)}
    </section>}

    {!!ownClaims.length&&<section className="account-ownership-section" aria-labelledby="account-ownership-heading">
      <div className="builder-section-heading"><div><h2 id="account-ownership-heading">Product access requests</h2></div></div>
      <div className="account-claims">{ownClaims.map(claim=>{
        const productName=allProducts.find(project=>project.id===claim.projectId)?.name??'Product listing';
        const expired=claim.expiresAt<=new Date();
        return <article className="account-claim-card" key={claim.id}>
          <div><span className={`trial-status status-${claim.status}`}>{claimStatus(claim.status,expired)}</span><h3>{productName}</h3>
            <p>{claim.repository}</p>
            {claim.status==='pending'&&claim.projectId.startsWith('organizer-ref-')&&<p><Link href={'/organizer/trial-packs?project='+encodeURIComponent(claim.projectId)+'&workflow=builder'}>Continue preparing your trial</Link></p>}
            {claim.status==='pending'&&claim.method==='review'&&<small>An organizer needs to review this request before publication.</small>}
            {claim.status==='pending'&&expired&&<small>This request expired. Start a new verification request if you still need access.</small>}
          </div>
          {claim.status==='pending'&&!expired&&claim.method==='organization'&&claim.userId===user.id&&<ActionForm action={verifyAction} className="account-verification-step">
            <p>Place this code in <code>.trycove-ownership</code> on the repository’s default branch before {claim.expiresAt.toLocaleString()}.</p>
            <code>{claim.id}</code><input type="hidden" name="claimId" value={claim.id}/>
            <PendingButton label="Verify repository file" pendingLabel="Checking…"/>
          </ActionForm>}
          {claim.status==='pending'&&!expired&&claim.method==='personal'&&claim.userId===user.id&&<ActionForm action={verifyAction}>
            <p>Trycove found a matching public repository for your GitHub account.</p><input type="hidden" name="claimId" value={claim.id}/>
            <PendingButton label="Verify repository ownership" pendingLabel="Verifying…"/>
          </ActionForm>}
          {organizer&&claim.status==='pending'&&claim.userId!==user.id&&<ActionForm action={reviewAction} className="account-review-form">
            <input type="hidden" name="claimId" value={claim.id}/><label>Review decision
              <select name="decision"><option value="rejected">Decline request</option><option value="approved">Grant product access</option></select></label>
            <label>Evidence and reason<textarea name="detail" minLength={10} maxLength={2000} required/></label>
            <PendingButton label="Save review" pendingLabel="Saving…"/></ActionForm>}
          {organizer&&claim.status==='approved'&&<ActionForm action={revokeAction} className="account-review-form">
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
    {!organizer&&process.env.TRYCOVE_BOOTSTRAP_ORGANIZER_ID===user.id&&<form action={bootstrapOrganizer}><PendingButton label="Activate configured organizer access" pendingLabel="Activating…" secondary/></form>}
  </section>;
}
