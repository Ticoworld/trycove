'use server';

import {randomUUID} from 'node:crypto';
import {and,eq} from 'drizzle-orm';
import {z} from 'zod';
import {preparedResources,trialPacks} from '../../../lib/schema';
import {readPackVersion} from '../../../lib/trials/trial-packs';
import {checkProjectPermission,lockProjectPermission,requireUser} from '../../../lib/authorization';
import {db} from '../../../lib/db';
import {revalidatePath} from 'next/cache';
import {refreshPublicData} from '../../../lib/public-cache';
import {registerPreparedResources} from '../../../lib/trials/register-prepared-resources';
import {confirmPlaygroundResource,playgroundApplication} from '../../../lib/trials/playground-apps';

export type ResourceActionState={kind:'idle'|'success'|'error';message:string;resourceIds?:string[]};
const safeRegistrationMessages=new Set([
 'Use each access ID only once.','Use an HTTPS address without login details, keys, query parameters or fragments.',
 'This access ID is already registered with different details.','This trial is no longer available.','Choose the live trial or its latest draft, then try again.',
 'Configure test access for this trial first.','Application does not match this trial.','Application origin does not match its configured receiver.','The trial version changed. Reload and retry registration.',
]);
function resourceError(cause:unknown,fallback:string) {
 if(cause instanceof z.ZodError)return 'Check the access IDs, label, type and HTTPS launch address, then try again.';
 if(cause instanceof Error&&safeRegistrationMessages.has(cause.message))return cause.message;
 return fallback;
}
function roomFields(form:FormData) {
 return {projectId:z.string().min(1).max(200).parse(form.get('projectId')),packId:z.string().min(1).max(80).parse(form.get('packId')),
  packVersion:z.coerce.number().int().positive().parse(form.get('packVersion'))};
}

export async function registerPreparedResource(_previous:ResourceActionState,form:FormData):Promise<ResourceActionState> {
 let projectId='';
 try {
  const user=await requireUser();
  const fields=roomFields(form);projectId=fields.projectId;
  const label=z.string().trim().min(1).max(100).parse(form.get('label'));
  const kind=z.enum(['environment','identity','access']).parse(form.get('kind'));
  const launchUrl=z.string().url().max(2048).parse(form.get('launchUrl'));
  const idText=z.string().max(4000).parse(form.get('resourceIds')??'').trim();
  const ids=idText?idText.split(/\s+/).map(value=>z.string().uuid().parse(value)):[randomUUID()];
   if(ids.length>100)return {kind:'error',message:'Register up to 100 access items at a time.'};
   if(form.get('enableVerified')==='on'&&ids.length>20)return {kind:'error',message:'To check and enable access during registration, use a batch of 20 or fewer. You can register larger batches first, then check selected items.'};
  const result=await registerPreparedResources({userId:user.id,...fields,enableVerified:form.get('enableVerified')==='on',resources:ids.map((id,index)=>({id,label:ids.length===1?label:`${label} ${index+1}`,kind,launchUrl}))});
  revalidatePath('/builder/'+projectId);
   return {kind:'success',message:`Added ${result.count} test access item${result.count===1?'':'s'}; application readiness is confirmed for ${result.ready}.`,resourceIds:ids};
  } catch(cause) {return {kind:'error',message:resourceError(cause,'Could not register test access. Check the trial and app receiver settings, then retry.')};}
}

export async function verifyPreparedResources(_previous:ResourceActionState,form:FormData):Promise<ResourceActionState> {
 let projectId='';
 try {
  const user=await requireUser();
  const fields=roomFields(form);projectId=fields.projectId;
  await checkProjectPermission(db,user.id,projectId,'edit');
  const [pack]=await db.select().from(trialPacks).where(eq(trialPacks.id,fields.packId));
  if(!pack||(fields.packVersion!==pack.latestVersion&&fields.packVersion!==pack.publishedVersion))return {kind:'error',message:'The trial version changed. Reload this page and retry the app check.'};
  const definition=await readPackVersion(fields.packId,fields.packVersion);
  if(definition.product.id!==projectId)return {kind:'error',message:'This trial does not belong to the selected product.'};
  const applicationId=definition.preparedResource?.applicationId;
  const application=applicationId?playgroundApplication(applicationId):null;
  const selectedValues=form.getAll('resourceIds');
   if(!selectedValues.length)return {kind:'error',message:'Select one or more active access items for this trial version.'};
   if(selectedValues.length>20)return {kind:'error',message:'Select up to 20 access items per check.'};
  const selectedIds=selectedValues.map(value=>z.string().uuid().parse(value));
  if(new Set(selectedIds).size!==selectedIds.length)return {kind:'error',message:'Select each access item only once.'};
  const allResources=await db.select().from(preparedResources).where(and(eq(preparedResources.packId,fields.packId),eq(preparedResources.packVersion,fields.packVersion),eq(preparedResources.retired,false)));
  const resources=allResources.filter(resource=>selectedIds.includes(resource.id));
   if(!applicationId||!application)return {kind:'error',message:'The app receiver is not configured for this trial. Check the server application settings.'};
   if(new URL(definition.application.url).origin!==application.origin||resources.some(resource=>new URL(resource.launchUrl).origin!==application.origin))return {kind:'error',message:'The trial app and access links do not match the configured receiver.'};
   if(!resources.length)return {kind:'error',message:'Select one or more active access items for this trial version.'};
  const checks=new Array<boolean>(resources.length);let cursor=0;
  await Promise.all(Array.from({length:Math.min(4,resources.length)},async()=>{
   while(cursor<resources.length){const index=cursor++;checks[index]=await confirmPlaygroundResource(applicationId,resources[index].id);}
  }));
  const ready=checks.filter(Boolean).length;
  await db.transaction(async tx=>{
   await lockProjectPermission(tx,user.id,projectId,'edit');
   const [current]=await tx.select().from(trialPacks).where(eq(trialPacks.id,fields.packId)).for('update');
   if(!current||(fields.packVersion!==current.latestVersion&&fields.packVersion!==current.publishedVersion))throw new Error('The trial version changed. Reload this page and retry the app check.');
   for(const [index,resource] of resources.entries())await tx.update(preparedResources).set({providerReady:checks[index]}).where(and(
    eq(preparedResources.id,resource.id),eq(preparedResources.packId,fields.packId),eq(preparedResources.packVersion,fields.packVersion),eq(preparedResources.retired,false)));
  });
  revalidatePath('/builder/'+projectId);
   return {kind:'success',message:`Application check finished: ${ready} ready, ${resources.length-ready} unavailable. Check any unavailable app records, then retry.`};
  } catch(cause) {return {kind:'error',message:resourceError(cause,'Could not check application readiness. Check the app receiver connection and retry.')};}
}

export async function setPreparedResourceAvailability(_previous:ResourceActionState,form:FormData):Promise<ResourceActionState> {
 let projectId='';
 try {
  const user=await requireUser();
  const fields=roomFields(form);projectId=fields.projectId;
  const id=z.string().uuid().parse(form.get('resourceId'));
  const enabled=z.enum(['true','false']).parse(form.get('enabled'))==='true';
  await db.transaction(async tx=>{
   await lockProjectPermission(tx,user.id,projectId,'edit');
   const [resource]=await tx.select().from(preparedResources).where(and(eq(preparedResources.id,id),eq(preparedResources.packId,fields.packId),eq(preparedResources.packVersion,fields.packVersion))).for('update');
   if(!resource)throw new Error('Resource unavailable.');
   if(enabled&&resource.retired)throw new Error('An exposed identity cannot be reused.');
   const definition=await readPackVersion(resource.packId,resource.packVersion,tx);
   if(definition.product.id!==projectId)throw new Error('Project permission is required.');
   const applicationId=definition.preparedResource?.applicationId;
   if(enabled&&applicationId){
    const application=playgroundApplication(applicationId);
    if(!application||new URL(resource.launchUrl).origin!==application.origin||new URL(definition.application.url).origin!==application.origin||!await confirmPlaygroundResource(applicationId,id))throw new Error('The application has not confirmed this resource is ready.');
   }
   if(enabled&&resource.assignedSessionId&&resource.expiresAt&&resource.expiresAt>new Date())throw new Error('This resource is still allocated.');
   if(enabled&&resource.assignedSessionId&&form.get('reset')!=='on')throw new Error('Confirm the external resource has been reset before enabling it.');
   await tx.update(preparedResources).set({enabled,...enabled?{assignedSessionId:null,expiresAt:null,...applicationId?{providerReady:true}:{}}:{}}).where(and(eq(preparedResources.id,id),eq(preparedResources.packId,resource.packId)));
  });
  revalidatePath('/builder/'+projectId);
   return {kind:'success',message:enabled?'Test access enabled for a new session.':'Test access disabled.'};
 } catch(cause) {
   const known=new Set(['Resource unavailable.','An exposed identity cannot be reused.','The application has not confirmed this resource is ready.','This resource is still allocated.','Confirm the external resource has been reset before enabling it.']);
  return {kind:'error',message:cause instanceof Error&&known.has(cause.message)?cause.message:resourceError(cause,'Could not update this resource. Reload the room and retry.')};
 }
}

import {isNull} from 'drizzle-orm';
import {authorizationAudit, followUps, handoffReports, projectDeclarations} from '../../../lib/schema';

const project = z.string().min(1).max(200);
export type BuilderActionState={kind:'idle'|'success'|'error';message:string};

function actionFailure(error:unknown,fallback:string) {
  if(error instanceof z.ZodError)return 'Check the required fields and try again.';
  if(error instanceof Error&&['Declaration is unavailable.','Approved feedback is unavailable.'].includes(error.message))return error.message;
  return fallback;
}

export async function saveDeclaration(_previous:BuilderActionState,form:FormData):Promise<BuilderActionState> {
  let projectId='';
  try {
    const user=await requireUser();
    projectId=project.parse(form.get('projectId'));
    const previousId=z.uuid().optional().parse(form.get('previousId')||undefined);
    const state=z.enum(['published','withdrawn']).parse(form.get('state'));
    await db.transaction(async tx=>{
      await lockProjectPermission(tx,user.id,projectId,'edit');
      const [previous]=previousId?await tx.select().from(projectDeclarations).where(and(eq(projectDeclarations.id,previousId),eq(projectDeclarations.projectId,projectId))):[];
      if(previousId&&(!previous||previous.moderation!=='visible'))throw new Error('Declaration is unavailable.');
      if(!previous&&state==='withdrawn')throw new Error('Choose a published declaration.');
      const kind=previous?.kind??z.enum(['testing-need','product-need','capability']).parse(form.get('kind'));
      const content=state==='withdrawn'?previous!.content:z.string().trim().min(1).max(2000).parse(form.get('content'));
      const prerequisites=state==='withdrawn'?previous!.prerequisites:z.string().trim().max(2000).parse(form.get('prerequisites'));
      await tx.insert(projectDeclarations).values({id:randomUUID(),projectId,authorId:user.id,kind,content,prerequisites,state,supersedesId:previousId});
    });
    revalidatePath('/builder/'+projectId);
    revalidatePath('/projects/'+projectId);
    revalidatePath('/map');
    refreshPublicData();
    revalidatePath('/trials');
    return {kind:'success',message:'Product needs and capabilities updated.'};
  } catch(error) {return {kind:'error',message:actionFailure(error,'Could not save this update. Your wording is still in the form; check your connection and try again.')};}
}

export async function respondToFeedback(_previous:BuilderActionState,form:FormData):Promise<BuilderActionState> {
  let projectId='';
  try {
    const user=await requireUser();
    projectId=project.parse(form.get('projectId'));
    const reportId=z.string().regex(/^[A-Za-z0-9_-]{16,40}$/).parse(form.get('reportId'));
    const note=z.string().trim().min(1).max(2000).parse(form.get('note'));
    await db.transaction(async tx=>{
      await lockProjectPermission(tx,user.id,projectId,'edit');
      const [report]=await tx.select().from(handoffReports).where(and(eq(handoffReports.id,reportId),eq(handoffReports.projectId,projectId),
        eq(handoffReports.kind,'feedback'),isNull(handoffReports.revokedAt))).for('update');
      if(!report)throw new Error('Approved feedback is unavailable.');
      const [event]=await tx.insert(followUps).values({handoffReportId:report.id,kind:'builder-responded',note,publicNote:false}).returning({id:followUps.id});
      await tx.insert(authorizationAudit).values({actorId:user.id,projectId,action:'builder-feedback-response',detail:String(event.id)});
    });
    revalidatePath('/builder/'+projectId);
    return {kind:'success',message:'Your response was saved in this private product workspace. The tester has not been contacted.'};
  } catch(error) {return {kind:'error',message:actionFailure(error,'Could not save your response. It is still in the form; check your connection and try again.')};}
}
