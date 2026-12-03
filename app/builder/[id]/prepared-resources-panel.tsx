'use client';

import {useActionState} from 'react';
import {registerPreparedResource, setPreparedResourceAvailability, verifyPreparedResources} from './actions';
import type {ResourceActionState} from './actions';
import {countPreparedResourceStates,preparedResourceState,preparedResourceStates} from '../../../lib/trials/prepared-resource-inventory';

type InventoryResource={id:string;label:string;kind:string;packVersion:number;enabled:boolean;providerReady:boolean;retired:boolean;assignedSessionId:string|null;expiresAt:string|null};
const initial:ResourceActionState={kind:'idle',message:''};
type State=typeof preparedResourceStates[number];

function Feedback({state}:{state:ResourceActionState}) {
 if(state.kind==='idle')return null;
 return <div className={`resource-feedback ${state.kind}`} role={state.kind==='error'?'alert':'status'}>
  <p>{state.message}</p>
   {state.resourceIds?.length ? <details><summary>Registered access IDs</summary><ul>{state.resourceIds.map(id=><li key={id}><code>{id}</code></li>)}</ul></details>:null}
 </div>;
}

function ResourceControl({projectId,packId,packVersion,integrated,resource,state}:{projectId:string;packId:string;packVersion:number;integrated:boolean;resource:InventoryResource;state:State}) {
 const [result,action,pending]=useActionState(setPreparedResourceAvailability,initial);
 const turnOn=state==='expired'||!resource.enabled;
 return <li className="prepared-resource-row">
   <div><strong>{resource.label}</strong><span>{resource.kind} · {state}</span><code>{resource.id}</code>
    {resource.providerReady&&<small>Application readiness confirmed</small>}
    {integrated&&!resource.providerReady&&<small>Application readiness is not confirmed. Select this access item and retry the check.</small>}
   {resource.assignedSessionId&&resource.expiresAt&&<small>Session access expires {new Date(resource.expiresAt).toLocaleString()}</small>}
  </div>
  {state!=='retired'&&<form action={action} className="resource-toggle">
   <input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="packId" value={packId}/><input type="hidden" name="packVersion" value={packVersion}/>
   <input type="hidden" name="resourceId" value={resource.id}/><input type="hidden" name="enabled" value={String(turnOn)}/>
   {turnOn&&resource.assignedSessionId&&<label><input type="checkbox" name="reset" required/> I reset access for the previous session</label>}
   <button className="button secondary" disabled={pending}>{pending?'Saving…':turnOn?'Enable':'Disable'}</button>
   <Feedback state={result}/>
  </form>}
 </li>;
}

export function PreparedResourcesPanel({projectId,packId,packVersion,versionLabel,integrated,resources}:{projectId:string;packId:string;packVersion:number;versionLabel:string;integrated:boolean;resources:InventoryResource[]}) {
 const [registrationState,registrationAction,pending]=useActionState(registerPreparedResource,initial);
 const [verificationState,verificationAction,verifying]=useActionState(verifyPreparedResources,initial);
 const now=new Date();
 const statusRows=resources.map(resource=>({...resource,expiresAt:resource.expiresAt?new Date(resource.expiresAt):null}));
 const counts=countPreparedResourceStates(statusRows,integrated,now);
 return <section className="prepared-resource-manager card stack">
   <h3>{versionLabel} · test access</h3>
  <p className="resource-counts">{preparedResourceStates.map(state=><span key={state}><strong>{counts[state]}</strong> {state}</span>)}</p>
   <p>Register access here, check it with the application, then enable it for testers. Private keys and recovery material stay with the provider.</p>
  <form action={registrationAction} className="stack resource-register">
   <input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="packId" value={packId}/><input type="hidden" name="packVersion" value={packVersion}/>
    <label>Access item label<input name="label" maxLength={100} required placeholder="Test environment"/></label>
    <label>Access IDs, one per line (optional)<textarea name="resourceIds" maxLength={4000} placeholder="Leave blank to create one new access item"/></label>
    <label>Access type<select name="kind"><option value="identity">Test identity</option><option value="environment">Application environment</option><option value="access">Application access</option></select></label>
    <label>Private launch address<input name="launchUrl" type="url" maxLength={2048} required placeholder="https://…"/></label>
    <label className="resource-checkbox"><input type="checkbox" name="enableVerified"/> {integrated?'Check and enable access items that are ready':'Enable newly registered access items'}</label>
    <button className="button" disabled={pending}>{pending?'Registering…':'Register test access'}</button>
   <Feedback state={registrationState}/>
  </form>
  {integrated&&resources.some(resource=>!resource.retired)&&<form action={verificationAction} className="resource-verification">
   <input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="packId" value={packId}/><input type="hidden" name="packVersion" value={packVersion}/>
    <details><summary>Select access items to check (up to 20)</summary><fieldset><legend>Application readiness</legend>{resources.filter(resource=>!resource.retired).map((resource,index)=><label key={resource.id}><input type="checkbox" name="resourceIds" value={resource.id} defaultChecked={index<20}/> {resource.label} · {resource.providerReady?'previously ready':'needs a check'}</label>)}</fieldset></details>
    <button className="button secondary" disabled={verifying}>{verifying?'Checking app…':'Check selected access'}</button>
   <Feedback state={verificationState}/>
  </form>}
   {resources.length>0&&<details className="resource-list"><summary>Manage {resources.length} access item{resources.length===1?'':'s'}</summary><ul>{resources.map((resource,index)=><ResourceControl key={resource.id} projectId={projectId} packId={packId} packVersion={packVersion} integrated={integrated} resource={resource} state={preparedResourceState(statusRows[index],integrated,now)}/>)}</ul></details>}
 </section>;
}
