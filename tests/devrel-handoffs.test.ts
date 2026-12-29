import {describe,expect,it,vi} from 'vitest';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import * as schema from '../lib/schema';
import {db} from '../lib/db';
import {createGuidedTrialStore} from '../lib/trials/guided-room-store';
import {createConnectionBrief,createFeedbackReport,exportFeedbackReport,readPublicHandoff,revokeHandoff,sendFeedback} from '../lib/handoffs';
import {verifyOrganizerKey} from '../lib/organizer-auth';
import {saveDraft,changeState} from '../app/organizer/trial-packs/actions';
import {readPackVersion, saveTrialDraft, setTrialPackState} from '../lib/trials/trial-packs';
import {eq} from 'drizzle-orm';

vi.mock('../lib/neon-auth', () => ({authConfigured: () => false}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
vi.mock('../lib/organizer-auth', async importOriginal => ({...await importOriginal<typeof import('../lib/organizer-auth')>(), hasOrganizerSession: vi.fn()}));
import {hasOrganizerSession} from '../lib/organizer-auth';

const migrationNames=['initial','connections','footprints','intelligence','trial_evidence','project_repositories','signal_intents','candidate_lifecycle','need_items','need_taxonomy','need_lineage_and_decisions','opportunity_qualification','opportunity_prior_work_reconciliations','external_source_snapshots','guided_trial_rooms','devrel_handoffs','trial_packs','identity'];
async function migrate(instance:PGlite){for(let i=0;i<migrationNames.length;i++)await instance.exec(await readFile(`migrations/${String(i+1).padStart(4,'0')}_${migrationNames[i]}.sql`,'utf8'));await instance.exec(await readFile('migrations/0028_builder_registry.sql','utf8'));await instance.exec(await readFile('migrations/0029_structured_trial_evidence.sql','utf8'))}
async function fixture(instance:PGlite){
 await instance.exec("INSERT INTO projects(id,name,description,source_url,revision,observed_at) VALUES ('ckbuilder-owlpilot-67','Owl Pilot test fixture','','https://invalid.example/owl','test-fixture-r0',now()),('consumer-test','Consumer test fixture','','https://invalid.example/consumer','test-fixture-r1',now()),('provider-test','Provider test fixture','','https://invalid.example/provider','test-fixture-r2',now())");
 await instance.exec("INSERT INTO opportunities(id,project_a,project_b,kind,problem,reasoning,requirements,experiment,status) VALUES ('need-bdf6f13b14eed451c7158856d0fd6f7b','ckbuilder-owlpilot-67','provider-test','user-testing','Test consumer need','Test-only fixture; not a real opportunity','Test-only prerequisite','Test-only experiment','contact-worthy')");
 await instance.exec("INSERT INTO evidence(opportunity_id,claim,source_url,revision,observed_at,verification) VALUES ('need-bdf6f13b14eed451c7158856d0fd6f7b','Test-only source claim','https://invalid.example/issue/51','fixture-r1',now(),'test fixture only; not source evidence')");
 await instance.exec("INSERT INTO candidate_capabilities(id,opportunity_id,capability_key,capability,consumer_project_id,provider_project_id,lifecycle_state,compatibility_state,freshness,summary,uncertainty,next_action,created_at,updated_at) VALUES ('candidate-test','need-bdf6f13b14eed451c7158856d0fd6f7b','test-cap','Provider test capability','consumer-test','provider-test','proposed','unknown','unresolved','Test-only consumer summary','Test-only unknowns','Invite a human conversation','2026-01-01Z','2026-01-01Z')");
}

describe('TC-03 handoff records',()=>{
 it('publishes only tester-approved notes, keeps private receipts unchanged and supports session-authorized revocation',async()=>{
  const instance=new PGlite();
  try{
   await migrate(instance);await fixture(instance);
   const testDb=drizzle(instance,{schema}) as unknown as typeof db;const store=createGuidedTrialStore(testDb);
   const started=await store.createSession('owl-pilot-ux',true);
   await store.recordStep({sessionId:started.sessionId,accessToken:started.accessToken,taskId:'account-addresses',status:'completed',note:'Approved note A'});
   await store.recordStep({sessionId:started.sessionId,accessToken:started.accessToken,taskId:'app-permissions',status:'stuck',note:'Private note B'});
   await store.finishSession({sessionId:started.sessionId,accessToken:started.accessToken});
   const before=await store.loadSession(started.sessionId,started.accessToken);expect(before?.receiptIntact).toBe(true);const beforeReceipt=before?.latestReceipt;
   const published=await createFeedbackReport({sessionId:started.sessionId,sessionToken:started.accessToken,approvedTaskIds:['account-addresses']},testDb,store);expect(published).not.toBeNull();
   const report=await readPublicHandoff(published!.token,testDb);expect(report?.kind).toBe('feedback');
   const tasks=report?.content.tasks as Array<{task:string;outcome:string;note?:string}>;
   expect(tasks.find(x=>x.task.includes('owner'))?.note).toBe('Approved note A');expect(JSON.stringify(report?.content)).not.toContain('Private note B');
   const exportInput = {packId:'owl-pilot-ux', sessionId:started.sessionId, reportId:published!.id, sessionToken:started.accessToken};
   const download = await exportFeedbackReport(exportInput,testDb,store);
   expect(download.status).toBe(200);
   const bytes = Buffer.from(await download.arrayBuffer());
   expect(download.headers.get('X-Content-SHA256')).toBe(createHash('sha256').update(bytes).digest('hex'));
   const body = bytes.toString('utf8');
   expect(JSON.parse(body)).toEqual({
     schemaVersion:'trycove-approved-handoff-export/1.0',
     exportedAt:expect.any(String),
     report:report?.content,
   });
   for (const privateValue of ['Private note B',started.accessToken,published!.token,beforeReceipt!.receiptSha256]) {
     expect(body).not.toContain(privateValue);
   }
   const other = await store.createSession('owl-pilot-ux',true);
   expect((await exportFeedbackReport({...exportInput,sessionId:other.sessionId},testDb,store)).status).toBe(404);
   expect((await exportFeedbackReport({...exportInput,sessionToken:other.accessToken},testDb,store)).status).toBe(404);
   expect((await exportFeedbackReport({...exportInput,packId:'wrong-pack'},testDb,store)).status).toBe(404);
   expect((await exportFeedbackReport({...exportInput,sessionToken:undefined},testDb,store)).status).toBe(404);
   const after=await store.loadSession(started.sessionId,started.accessToken);expect(after?.latestReceipt?.version).toBe(beforeReceipt?.version);expect(after?.latestReceipt?.receiptSha256).toBe(beforeReceipt?.receiptSha256);
   expect(await revokeHandoff(published!.id,started.sessionId,'wrong-token',testDb,store)).toBe(false);expect(await readPublicHandoff(published!.token,testDb)).not.toBeNull();
   expect(await revokeHandoff(published!.id,started.sessionId,started.accessToken,testDb,store)).toBe(true);expect(await readPublicHandoff(published!.token,testDb)).toBeNull();
   expect((await exportFeedbackReport(exportInput,testDb,store)).status).toBe(404);
  }finally{await instance.close()}
 },30000);

 it('delivers a stuck tester’s answer without finishing, and keeps one report per session',async()=>{
  const instance=new PGlite();
  try{
   await migrate(instance);await fixture(instance);
   const testDb=drizzle(instance,{schema}) as unknown as typeof db;const store=createGuidedTrialStore(testDb);
   const started=await store.createSession('owl-pilot-ux',true);
   const session={sessionId:started.sessionId,accessToken:started.accessToken};
   const send=(sentTaskIds:string[],sessionToken=started.accessToken)=>sendFeedback({sessionId:started.sessionId,sessionToken,sentTaskIds},testDb);
   await store.recordStep({...session,taskId:'account-addresses',status:'completed',note:'Never sent'});
   await store.recordStep({...session,taskId:'app-permissions',status:'stuck',note:'Stuck here'});
   expect(await send(['app-permissions'],'wrong-token')).toBeNull();
   expect(await testDb.select().from(schema.handoffReports)).toEqual([]);

   const first=await send(['app-permissions']);
   const read=async()=>JSON.stringify((await readPublicHandoff(first!.token,testDb))?.content);
   expect(await read()).toContain('Stuck here');
   expect(await read()).not.toContain('Never sent');
   expect((await store.loadSession(session.sessionId,session.accessToken))?.session.completedAt).toBeNull();
   expect((await exportFeedbackReport({packId:'owl-pilot-ux',sessionId:session.sessionId,reportId:first!.id,sessionToken:session.accessToken},testDb,store)).status).toBe(200);

   await store.recordStep({...session,taskId:'app-permissions',status:'completed',note:'Worked on the second try'});
   await store.finishSession(session);
   const [second,third]=await Promise.all([send(['app-permissions']),send(['app-permissions'])]);
   expect([second?.id,third?.id]).toEqual([first!.id,first!.id]);
   expect(await testDb.select().from(schema.handoffReports)).toHaveLength(1);
   expect(await read()).toContain('Worked on the second try');
   expect(await read()).not.toContain('Never sent');

   expect(await revokeHandoff(first!.id,session.sessionId,session.accessToken,testDb,store)).toBe(true);
   expect(await readPublicHandoff(first!.token,testDb)).toBeNull();
   const again=await send(['account-addresses']);
   expect(again?.id).not.toBe(first!.id);
   expect(JSON.stringify((await readPublicHandoff(again!.token,testDb))?.content)).not.toContain('Worked on the second try');
  }finally{await instance.close()}
 },30000);

 it('runs a builder-declared second room through approval and download', async () => {
  const instance = new PGlite();
  try {
   await migrate(instance);
   await fixture(instance);
   const testDb = drizzle(instance, {schema}) as unknown as typeof db;
   const store = createGuidedTrialStore(testDb);
   const draft = {
    id: 'second-room', productId: 'consumer-test', description: 'Fixture-only testing room',
    request: {kind:'builder-declared', text:'Tell us where navigation is unclear.'},
    application: {name:'Fixture app',url:'https://invalid.example/app',network:'CKB Testnet',version:'Fixture'},
    prerequisites: ['No wallet needed'], safety: ['No transactions'],
    tasks: [{id:'navigation',title:'Find navigation',instructions:'Open the menu.',expected:'The navigation menu opens.',observe:['Is it readable?']}],
   };
   const databaseContext = globalThis as typeof globalThis & {tcDb?: typeof db};
   databaseContext.tcDb = testDb;
   const draftForm = new FormData();
   draftForm.set('definition', JSON.stringify(draft));
   draftForm.set('mode','create');
   draftForm.set('workflow','organizer');
   vi.mocked(hasOrganizerSession).mockResolvedValue(false);
   expect(await saveDraft({kind:'idle',message:''},draftForm)).toMatchObject({kind:'error'});
   vi.mocked(hasOrganizerSession).mockResolvedValue(true);
   await expect(saveDraft({kind:'idle',message:''},draftForm)).rejects.toMatchObject({digest:expect.stringContaining('room=second-room&notice=saved&draft=1')});
   const pack = {id:draft.id};
   expect((await readPackVersion(pack.id, 1, testDb)).request).toMatchObject({...draft.request,verification:'Entered by a Trycove organizer. Builder participation has not been confirmed.'});
   const collision=await saveDraft({kind:'idle',message:''},draftForm);
   expect(collision).toMatchObject({kind:'error',message:'A trial already uses this link name. Change the link name and try again.'});
   expect((await testDb.select().from(schema.trialPackVersions).where(eq(schema.trialPackVersions.packId,pack.id))).map(row=>row.version)).toEqual([1]);
   await expect(store.createSession(pack.id,true)).rejects.toThrow();
   const publishForm = new FormData();
   publishForm.set('id',pack.id);
   publishForm.set('version','1');
   publishForm.set('state','published');
   await expect(changeState(publishForm)).rejects.toMatchObject({digest:expect.stringContaining('room=second-room')});
   const session = await store.createSession(pack.id,true);
   const credential = {sessionId:session.sessionId, accessToken:session.accessToken};
   await store.recordStep({...credential,taskId:'navigation',status:'failed',note:'Private fixture note',failureEvidence:'Fixture error: menu unavailable'});
   await saveTrialDraft({...draft,tasks:[{...draft.tasks[0],title:'Updated task'}]},testDb,undefined,{mode:'edit',requestContext:'organizer'});
   await setTrialPackState(pack.id, 2, 'published', testDb);
   const resumed = await store.loadSession(session.sessionId, session.accessToken);
   expect(resumed?.definition.tasks[0].title).toBe('Find navigation');
   expect(resumed?.definition.version).toBe('1');
   expect(resumed?.events).toHaveLength(1);
   await setTrialPackState(pack.id,2,'paused',testDb);
   await expect(store.createSession(pack.id,true)).rejects.toThrow();
   expect(await store.loadSession(session.sessionId,'other-credential')).toBeNull();
   await store.finishSession(credential);
   expect(await testDb.select().from(schema.handoffReports)).toEqual([]);
   const report = await createFeedbackReport({sessionId:session.sessionId,sessionToken:session.accessToken,approvedTaskIds:[]},testDb,store);
   expect(report).not.toBeNull();
   const shared = await readPublicHandoff(report!.token,testDb);
   expect(shared?.content.request).toMatchObject(draft.request);
   expect(shared?.content.taskSet).toMatchObject({id:pack.id,version:'1'});
   expect(shared?.content.tasks).toEqual([expect.objectContaining({taskId:'navigation',outcomeCode:'failed',expected:'The navigation menu opens.'})]);
   const response = await exportFeedbackReport({packId:pack.id,sessionId:session.sessionId,reportId:report!.id,sessionToken:session.accessToken},testDb,store);
   expect(response.status).toBe(200);
   const body = await response.text();
   expect(body).not.toContain('Private fixture note');
   expect(body).not.toContain('Fixture error: menu unavailable');
   const approved=await createFeedbackReport({sessionId:session.sessionId,sessionToken:session.accessToken,approvedTaskIds:['navigation']},testDb,store);
   const approvedCopy=await readPublicHandoff(approved!.token,testDb);
   expect(approvedCopy?.content.tasks).toEqual([expect.objectContaining({note:'Private fixture note',failureEvidence:'Fixture error: menu unavailable'})]);
   expect(body).toContain('No wallet needed');
   await setTrialPackState(pack.id,2,'closed',testDb);
   await expect(setTrialPackState(pack.id,2,'published',testDb)).rejects.toThrow();
  } finally {
   delete (globalThis as typeof globalThis & {tcDb?: typeof db}).tcDb;
   vi.mocked(hasOrganizerSession).mockReset();
   await instance.close();
  }
 }, 30000);

 it('keeps connection hypotheses, uncertainty and append-only follow-up explicit',async()=>{
  const instance=new PGlite();const original=process.env.TRYCOVE_WRITE_KEY;
  try{
   await migrate(instance);await fixture(instance);const testDb=drizzle(instance,{schema}) as unknown as typeof db;
   process.env.TRYCOVE_WRITE_KEY='test-organizer-key';expect(verifyOrganizerKey('bad')).toBe(false);expect(verifyOrganizerKey('test-organizer-key')).toBe(true);
   const result=await createConnectionBrief({opportunityId:'need-bdf6f13b14eed451c7158856d0fd6f7b',capabilityId:'candidate-test',approvedFields:['need','offer','why','evidence']},testDb);expect('token'in result).toBe(true);
   const token='token'in result&&typeof result.token==='string'?result.token:'';const reportId='id'in result&&typeof result.id==='string'?result.id:'';if(!token||!reportId)throw new Error('Connection fixture was not published.');
   const publicBrief=await readPublicHandoff(token,testDb);expect(publicBrief?.kind).toBe('connection');expect(publicBrief?.content).toMatchObject({need:'Test consumer need',providerOffer:'Provider test capability',whyUseful:'Test-only consumer summary'});expect((publicBrief?.content.unknowns as string[]).some(x=>x.includes('unknown'))).toBe(true);
   const [row]=await testDb.select().from(schema.handoffReports).where(eq(schema.handoffReports.id,reportId));
   await testDb.insert(schema.followUps).values({opportunityId:row.opportunityId,handoffReportId:row.id,kind:'introduction-made',note:'Private test fixture event only',sourceUrl:'https://invalid.example/private-event',publicNote:false,createdAt:new Date()});
   await expect(testDb.update(schema.followUps).set({note:'changed'}).where(eq(schema.followUps.handoffReportId,row.id))).rejects.toThrow();
   const publicTimeline=(await readPublicHandoff(token,testDb))?.timeline;expect(publicTimeline).toEqual([]);
  }finally{if(original===undefined)delete process.env.TRYCOVE_WRITE_KEY;else process.env.TRYCOVE_WRITE_KEY=original;await instance.close()}
 },30000);
});
