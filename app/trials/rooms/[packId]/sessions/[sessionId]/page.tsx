import {readPrivateTrial} from '@/lib/trials/private-trial-access';
import {feedbackExportPath,feedbackRequest} from '../../../../../../lib/handoffs';
import {notFound} from 'next/navigation';
import {db} from '../../../../../../lib/db';
import {isPudgeTrial,type GuidedTrialStatus} from '../../../../../../lib/trials/room-definitions';
import {feedbackListingConsents,handoffReports,quotaCellApprovals,trialParticipations} from '../../../../../../lib/schema';
import {eq} from 'drizzle-orm';
import {TrialReceipts,TrialStudio} from './trial-studio';
import {KhieSession} from './khie-session';
import {readWalletSession} from '@/lib/trials/wallet-session-store';
import {crowdCellGuide} from '@/lib/trials/crowdcell-campaign-room';
import Link from 'next/link';
import {authenticatedUser} from '../../../../../../lib/authorization';
import {changeListingConsent,linkTrialParticipation,claimResource} from './actions';
import {getPreparedResource} from '../../../../../../lib/trials/prepared-resources';
import {FeedbackHandoff,SentFeedback} from './feedback-handoff';
import {PlaygroundLaunch} from './playground-launch';
import {RemainingTime} from './remaining-time';
import {ClaimButton} from './claim-button';
import {PudgeRequest} from './pudge-request';
import {TransactionCheck} from './transaction-check';
import {checkSessionAvailability} from './availability-action';
import {ActionForm} from '../../../../../account/action-form';
import {pudgeFundingEnabled} from '../../../../../../lib/trials/pudge-funding';
import {recoverableWalletProfile} from '../../../../../../lib/trials/recoverable-wallet-profile';
import {KhieTemporaryWalletProviderSlot} from './khie-provider-slot';
import {readManagedWallet,usesManagedPocket} from '../../../../../../lib/trials/managed-pocket-wallet';
import {checkManagedPocketResult} from './managed-pocket-result';
import {publicQuotaCell,quotaCellHandoffUrl} from '@/lib/trials/public-quota-cell';
import {QuotaCellApproval} from './quota-cell-approval';
import {scenarioPreviewAccess} from '@/lib/trials/scenario-preview-access';
import styles from './studio.module.css';
export const dynamic='force-dynamic';
export const revalidate=0;
export const metadata={robots:{index:false,follow:false},referrer:'no-referrer'};
export default async function GuidedTrialSessionPage({params}:{params:Promise<{packId:string;sessionId:string}>}){
 const {packId,sessionId}=await params;
 const access=await readPrivateTrial(packId,sessionId);
 if(!access?.trial.latestReceipt)notFound();
 const {token,trial:loaded}=access;
 const resource=loaded.definition.preparedResource ? await getPreparedResource(sessionId,packId,token) : null;
 const managed=usesManagedPocket(packId,loaded.definition.preparedResource?.applicationId);
 const wallet=managed&&resource?.assigned ? await readManagedWallet(resource.assigned.id) : null;
 const pocketUrl=wallet?.pocket&&resource?.assigned ? new URL(resource.assigned.launchUrl) : null;
 if(pocketUrl&&wallet?.pocket)pocketUrl.searchParams.set('pocket',wallet.pocket);
 const walletOnly=loaded.definition.preparedResource?.walletOnly===true;
 const recoverable=Boolean(recoverableWalletProfile(loaded.definition));
 const latest=Object.fromEntries(loaded.definition.tasks.map(task=>{const event=loaded.events.filter(e=>e.taskId===task.id).at(-1);return [task.id,event?{status:event.status as GuidedTrialStatus,note:event.note,failureEvidence:event.failureEvidence}:null]}));
 const reportRows=await db.select({id:handoffReports.id,shareToken:handoffReports.shareToken,createdAt:handoffReports.createdAt,revokedAt:handoffReports.revokedAt, listed:feedbackListingConsents.reportId}).from(handoffReports).leftJoin(feedbackListingConsents,eq(feedbackListingConsents.reportId,handoffReports.id)).where(eq(handoffReports.sessionId,sessionId));
 const sent=reportRows.filter(report=>!report.revokedAt).map(report=>({id:report.id,url:`/share/${report.shareToken}`,exportUrl:feedbackExportPath(packId,sessionId,report.id)}));
 const sentPanel=!!sent.length&&<SentFeedback productName={loaded.definition.product.name} sessionId={sessionId} reports={sent}/>;
 if(managed&&publicQuotaCell(packId)){
  const launchUrl=resource?.assigned&&wallet?.pocket&&!loaded.session.completedAt?quotaCellHandoffUrl(resource.assigned,wallet.pocket):null;
  const approvals=await db.select({kind:quotaCellApprovals.kind,state:quotaCellApprovals.state,
   hash:quotaCellApprovals.hash,confirmedAt:quotaCellApprovals.confirmedAt})
   .from(quotaCellApprovals).where(eq(quotaCellApprovals.sessionId,sessionId));
  const payment=approvals.find(row=>row.kind==='payment'&&row.confirmedAt);
  const initial={approvals:approvals.map(({kind,state})=>({kind,state})),
   receipt:payment?.hash?{hash:payment.hash,confirmed:true}:undefined};
  return <div className="bleed stack">
   <h1 className={styles.framed}>QuotaCell trial</h1>
   <QuotaCellApproval packId={packId} sessionId={sessionId} launchUrl={launchUrl} initial={initial}>
    <TrialStudio packId={packId} sessionId={sessionId} definition={loaded.definition} initialAnswers={latest}
     finished={!!loaded.session.completedAt} receiptIntact={loaded.receiptIntact}
     receipts={loaded.receipts.map(r=>({version:r.version,sha256:r.receiptSha256,createdAt:r.createdAt.toISOString(),receipt:r.receipt}))}/>
   </QuotaCellApproval>
   {sentPanel&&<div className={styles.after}>{sentPanel}</div>}
  </div>;
 }
 const [user, [participation], workbench] = await Promise.all([
  authenticatedUser(),
  db.select({sessionId: trialParticipations.sessionId}).from(trialParticipations).where(eq(trialParticipations.sessionId,sessionId)),
  packId===process.env.TRYCOVE_CKB_WORKBENCH_PACK ? scenarioPreviewAccess() : null,
 ]);
 const request=loaded.session.completedAt&&!sent.length?await feedbackRequest(loaded.definition):null;
 const canProvision=resource ? 'provision' in resource && Boolean((resource as {provision?:boolean}).provision) : false;
 const campaign=loaded.definition.preparedResource?.transactionPolicy==='crowdcell-create';
 const walletSession=campaign?await readWalletSession(sessionId,Boolean(loaded.session.completedAt),false):null;
 const walletResource=resource?.assigned;
 const testAccess=resource&&<section id="prepared-resource" className={styles.access}>
  <h2>Test access</h2>
  {(managed||loaded.definition.readiness?.wallet==='mobile-wallet')&&walletResource&&!loaded.session.completedAt&&
    <KhieTemporaryWalletProviderSlot packId={packId} sessionId={sessionId} resourceId={walletResource.id} showRelay={walletOnly}/>}
  <p>{loaded.definition.preparedResource?.description}</p>
  {walletResource ? <>
    <p>{walletResource.label} · {walletResource.expiresAt&&<RemainingTime expiresAt={walletResource.expiresAt.toISOString()}/>}</p>
    {managed&&pocketUrl&&!loaded.session.completedAt ?
      <a className="button" href={pocketUrl.href} target="_blank" rel="noreferrer">{loaded.definition.preparedResource?.launchLabel??'Open prepared Pocket'}</a> :
      walletOnly&&!loaded.session.completedAt ?
        <a className="button" href={loaded.definition.application.url} target="_blank" rel="noreferrer">{loaded.definition.preparedResource?.launchLabel??`Open ${loaded.definition.application.name}`}</a> :
        walletResource.kind==='identity'&&!loaded.session.completedAt ?
          <PlaygroundLaunch packId={packId} sessionId={sessionId} launchUrl={walletResource.launchUrl} label={loaded.definition.preparedResource?.launchLabel??`Open ${loaded.definition.application.name}`}/> :
          walletResource.kind==='identity' ? <p>Playground session completed.</p> :
            <a className="button" href={walletResource.launchUrl} target="_blank" rel="noreferrer">Open test access</a>}
  </> : loaded.session.completedAt ? <p>This session is complete.</p> :
    resource.pending ? <p role="status">Your Pudge wallet is being funded. Reload this session to check its status.</p> :
      canProvision ? <PlaygroundLaunch packId={packId} sessionId={sessionId} launchUrl={new URL(loaded.definition.application.url).href}
        label={loaded.definition.preparedResource?.launchLabel??`Open ${loaded.definition.application.name}`} provision/> : <>
        <p>{resource.expired?'Your access has expired. You can still report what happened.':resource.available?'Test access is ready.':'No test access is available right now. You can still report a blocker.'}</p>
        {!campaign&&<ClaimButton action={claimResource} packId={packId} sessionId={sessionId} disabled={!resource.available}
          label={loaded.definition.preparedResource?.claimLabel??'Get test access'}/>}
      </>}
 </section>;
 const appCheck=<ActionForm action={checkSessionAvailability.bind(null,packId,sessionId)}><button type="submit" className="button secondary">Check if the app is up</button></ActionForm>;
 const receipts=loaded.receipts.map(r=>({version:r.version,sha256:r.receiptSha256,createdAt:r.createdAt.toISOString(),receipt:r.receipt}));
 return <div className="bleed">{walletSession ? <KhieSession packId={packId} sessionId={sessionId} appName={loaded.definition.application.name}
   network={loaded.definition.application.network} guide={crowdCellGuide} initial={walletSession} taskIds={loaded.definition.tasks.map(task=>task.id)}
   finished={Boolean(loaded.session.completedAt)} help={appCheck}/> :
  <TrialStudio packId={packId} sessionId={sessionId} definition={loaded.definition} initialAnswers={latest}
   finished={!!loaded.session.completedAt} receiptIntact={loaded.receiptIntact} receipts={receipts} resource={testAccess}/>}
 {walletSession&&!loaded.session.completedAt&&sentPanel&&<div className={styles.after}>{sentPanel}</div>}
 {(!walletSession||!!loaded.session.completedAt)&&<div className={styles.after}>{walletOnly&&!loaded.definition.preparedResource?.transactionPolicy&&<TransactionCheck packId={packId} sessionId={sessionId} prepared/>}{managed&&resource?.assigned&&<ActionForm action={checkManagedPocketResult.bind(null,packId,sessionId)}><button type="submit" className="button secondary">Verify Pocket payment</button></ActionForm>}
 {workbench&&<Link className="button secondary" href={`/trials/rooms/${encodeURIComponent(packId)}/sessions/${encodeURIComponent(sessionId)}/ckb`}>Open CKB workbench</Link>}
 {packId===process.env.TRYCOVE_FIBER_TRIAL_PACK&&<a className="button secondary" href={`/trials/rooms/${encodeURIComponent(packId)}/sessions/${encodeURIComponent(sessionId)}/fiber`}>Open Fiber playground</a>}
 {sentPanel}
 {!!loaded.session.completedAt&&request&&<FeedbackHandoff productName={loaded.definition.product.name} packId={packId} sessionId={sessionId} items={loaded.definition.tasks.map(t=>({taskId:t.id,title:t.title,outcome:latest[t.id]?.status??'not_recorded',note:latest[t.id]?.note??'',expected:t.expected,failureEvidence:latest[t.id]?.failureEvidence??''}))} request={request.text} requestKind={request.kind} requestVerification={request.verification} sourceUrl={request.sourceUrl} startedAt={loaded.session.startedAt.toISOString()} completedAt={loaded.session.completedAt.toISOString()} environment={loaded.definition.application.network} versionLimitations={loaded.definition.application.version} prerequisites={loaded.definition.prerequisites??[]} existingReports={reportRows.map(r=>({id:r.id,createdAt:r.createdAt.toISOString(),revoked:!!r.revokedAt,url:`/share/${r.shareToken}`,exportUrl:feedbackExportPath(packId,sessionId,r.id)}))}/>}
 {!!loaded.session.completedAt&&<section className="stack">
   <h2>Keep a copy</h2>
   {participation ? <p>Saved to your account.</p> : user ? <form action={linkTrialParticipation} className="stack">
     <input type="hidden" name="sessionId" value={sessionId}/><input type="hidden" name="packId" value={packId}/>
     <label><input type="checkbox" name="consent" required/> Save this trial to my account</label>
     <button className="button secondary">Save</button>
   </form> : <p>Only this browser can open it again. To keep it in an account, <Link href="/account" target="_blank" rel="noreferrer">sign in</Link> in a new tab, then reload here.</p>}
   {reportRows.filter(report => !report.revokedAt).map(report => <form action={changeListingConsent} key={report.id} className="stack">
     <input type="hidden" name="reportId" value={report.id}/><input type="hidden" name="sessionId" value={sessionId}/><input type="hidden" name="packId" value={packId}/>
     <label><input type="checkbox" name="consent" defaultChecked={!!report.listed}/> Show my report on the public Trial reports page</label>
     <button className="button secondary">Save choice</button>
   </form>)}
 </section>}
 {walletSession?<TrialReceipts intact={loaded.receiptIntact} receipts={receipts}/>:<details className={styles.trouble}><summary>Having trouble?</summary><div className="stack">
   {appCheck}
   {!walletOnly&&isPudgeTrial(loaded.definition)&&<TransactionCheck packId={packId} sessionId={sessionId}/>}
   {pudgeFundingEnabled()&&!recoverable&&packId!==process.env.TRYCOVE_FIBER_TRIAL_PACK&&<PudgeRequest packId={packId} sessionId={sessionId} version={Number(loaded.session.definitionVersion)} userId={user?.id} preparation={loaded.definition.readiness?.pudgePreparation} finished={!!loaded.session.completedAt}/>}
 </div></details>}
 </div>}</div>;
}
