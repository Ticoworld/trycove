import {feedbackExportPath,feedbackRequest} from '../../../../../../lib/handoffs';
import {cookies} from 'next/headers';
import {notFound} from 'next/navigation';
import {db} from '../../../../../../lib/db';
import {guidedTrialStore} from '../../../../../../lib/trials/guided-room-store';
import {GUIDED_TRIAL_ACCESS_COOKIE} from '../../../../../../lib/trials/room-auth';
import {isPudgeTrial,type GuidedTrialStatus} from '../../../../../../lib/trials/room-definitions';
import {feedbackListingConsents,handoffReports,trialParticipations} from '../../../../../../lib/schema';
import {eq} from 'drizzle-orm';
import {TrialStudio} from './trial-studio';
import Link from 'next/link';
import {authenticatedUser} from '../../../../../../lib/authorization';
import {changeListingConsent,linkTrialParticipation,claimResource} from './actions';
import {getPreparedResource} from '../../../../../../lib/trials/prepared-resources';
import {FeedbackHandoff} from './feedback-handoff';
import {PlaygroundLaunch} from './playground-launch';
import {RemainingTime} from './remaining-time';
import {ClaimButton} from './claim-button';
import {PudgeRequest} from './pudge-request';
import {TransactionCheck} from './transaction-check';
import {checkSessionAvailability} from './availability-action';
import {ActionForm} from '../../../../../account/action-form';
import {pudgeFundingEnabled} from '../../../../../../lib/trials/pudge-funding';
import {KhieTemporaryWalletProviderSlot} from './khie-provider-slot';
import {readManagedWallet,usesManagedPocket} from '../../../../../../lib/trials/managed-pocket-wallet';
import {checkManagedPocketResult} from './managed-pocket-result';
import styles from './studio.module.css';
export const dynamic='force-dynamic';
export const revalidate=0;
export const metadata={robots:{index:false,follow:false},referrer:'no-referrer'};
export default async function GuidedTrialSessionPage({params}:{params:Promise<{packId:string;sessionId:string}>}){
 const {packId,sessionId}=await params;
 if(!/^[A-Za-z0-9_-]{16,40}$/.test(sessionId))notFound();
 const token=(await cookies()).get(GUIDED_TRIAL_ACCESS_COOKIE)?.value;
 if(!token)notFound();
 const loaded=await guidedTrialStore.loadSession(sessionId,token);
 if(!loaded || loaded.session.packId!==packId || !loaded.latestReceipt)notFound();
 const resource=loaded.definition.preparedResource ? await getPreparedResource(sessionId,packId,token) : null;
 const managed=usesManagedPocket(packId,loaded.definition.preparedResource?.applicationId);
 const wallet=managed&&resource?.assigned ? await readManagedWallet(resource.assigned.id) : null;
 const pocketUrl=wallet?.pocket&&resource?.assigned ? new URL(resource.assigned.launchUrl) : null;
 if(pocketUrl&&wallet?.pocket)pocketUrl.searchParams.set('pocket',wallet.pocket);
 const walletOnly=loaded.definition.preparedResource?.walletOnly===true;
 const latest=Object.fromEntries(loaded.definition.tasks.map(task=>{const event=loaded.events.filter(e=>e.taskId===task.id).at(-1);return [task.id,event?{status:event.status as GuidedTrialStatus,note:event.note,failureEvidence:event.failureEvidence}:null]}));
 const [user, [participation]] = await Promise.all([
  authenticatedUser(),
  db.select({sessionId: trialParticipations.sessionId}).from(trialParticipations).where(eq(trialParticipations.sessionId,sessionId)),
 ]);
 const [request,reportRows]=loaded.session.completedAt?await Promise.all([
  feedbackRequest(loaded.definition),
  db.select({id:handoffReports.id,shareToken:handoffReports.shareToken,createdAt:handoffReports.createdAt,revokedAt:handoffReports.revokedAt, listed:feedbackListingConsents.reportId}).from(handoffReports).leftJoin(feedbackListingConsents,eq(feedbackListingConsents.reportId,handoffReports.id)).where(eq(handoffReports.sessionId,sessionId)),
 ]):[null,[]];
 const canProvision=resource ? 'provision' in resource && Boolean((resource as {provision?:boolean}).provision) : false;
 return <div className="bleed"><TrialStudio packId={packId} sessionId={sessionId} definition={loaded.definition} initialAnswers={latest} finished={!!loaded.session.completedAt} receiptIntact={loaded.receiptIntact} receipts={loaded.receipts.map(r=>({version:r.version,sha256:r.receiptSha256,createdAt:r.createdAt.toISOString(),receipt:r.receipt}))} resource={resource && <section id="prepared-resource" className={styles.access}><h2>Test access</h2>{(managed||loaded.definition.readiness?.wallet==='mobile-wallet')&&resource?.assigned&&!loaded.session.completedAt&&<KhieTemporaryWalletProviderSlot packId={packId} sessionId={sessionId} resourceId={resource.assigned.id} showRelay={walletOnly}/>}<p>{loaded.definition.preparedResource?.description}</p>{resource.assigned ? <><p>{resource.assigned.label} · {resource.assigned.expiresAt && <RemainingTime expiresAt={resource.assigned.expiresAt.toISOString()}/>}</p>{managed&&pocketUrl&&!loaded.session.completedAt?<a className="button" href={pocketUrl.href} target="_blank" rel="noreferrer">{loaded.definition.preparedResource?.launchLabel ?? 'Open prepared Pocket'}</a>:walletOnly&&!loaded.session.completedAt?<a className="button" href={loaded.definition.application.url} target="_blank" rel="noreferrer">{loaded.definition.preparedResource?.launchLabel ?? `Open ${loaded.definition.application.name}`}</a>:resource.assigned.kind==='identity'&&!loaded.session.completedAt?<PlaygroundLaunch packId={packId} sessionId={sessionId} launchUrl={resource.assigned.launchUrl} label={loaded.definition.preparedResource?.launchLabel ?? `Open ${loaded.definition.application.name}`}/>:resource.assigned.kind==='identity'?<p>Playground session completed.</p>:<a className="button" href={resource.assigned.launchUrl} target="_blank" rel="noreferrer">Open test access</a>}</> : loaded.session.completedAt ? <p>This session is complete.</p> : canProvision ? <PlaygroundLaunch packId={packId} sessionId={sessionId} launchUrl={new URL(loaded.definition.application.url).href} label={loaded.definition.preparedResource?.launchLabel ?? `Open ${loaded.definition.application.name}`} provision/> : <><p>{resource.expired?'Your access has expired. You can still report what happened.':resource.available?'Test access is ready.':'No test access is available right now. You can still report a blocker.'}</p><ClaimButton action={claimResource} packId={packId} sessionId={sessionId} disabled={!resource.available} label={loaded.definition.preparedResource?.claimLabel ?? "Get test access"}/></>}</section>}/>
 <div className={styles.after}>{walletOnly&&<TransactionCheck packId={packId} sessionId={sessionId} prepared/>}{managed&&resource?.assigned&&<ActionForm action={checkManagedPocketResult.bind(null,packId,sessionId)}><button type="submit" className="button secondary">Verify Pocket payment</button></ActionForm>}
 {packId===process.env.TRYCOVE_CKB_WORKBENCH_PACK&&<Link className="button secondary" href={`/trials/rooms/${encodeURIComponent(packId)}/sessions/${encodeURIComponent(sessionId)}/ckb`}>Open CKB workbench</Link>}
 {packId===process.env.TRYCOVE_FIBER_TRIAL_PACK&&<a className="button secondary" href={`/trials/rooms/${encodeURIComponent(packId)}/sessions/${encodeURIComponent(sessionId)}/fiber`}>Open Fiber playground</a>}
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
 <details className={styles.trouble}><summary>Having trouble?</summary><div className="stack">
   <ActionForm action={checkSessionAvailability.bind(null,packId,sessionId)}><button type="submit" className="button secondary">Check if the app is up</button></ActionForm>
   {!walletOnly&&isPudgeTrial(loaded.definition)&&<TransactionCheck packId={packId} sessionId={sessionId}/>}
   {pudgeFundingEnabled()&&packId!==process.env.TRYCOVE_FIBER_TRIAL_PACK&&<PudgeRequest packId={packId} sessionId={sessionId} version={Number(loaded.session.definitionVersion)} userId={user?.id} preparation={loaded.definition.readiness?.pudgePreparation} finished={!!loaded.session.completedAt}/>}
 </div></details>
 </div></div>;
}
