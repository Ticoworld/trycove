import {randomUUID} from 'node:crypto';
import {and,count,eq,gt,sql} from 'drizzle-orm';
import {z} from 'zod';
import {lockProjectPermission} from '../authorization';
import {db} from '../db';
import {coordinatedTrials} from '../schema';
import {readPublicTrialPack} from './trial-packs';
import {inspectPudgeTransaction,txHash} from './pudge-chain';

export const scenarios={
  'crowdcell-pledge':{
    title:'CrowdCell concurrent pledge',
    roles:['First pledger','Second pledger'],
    instructions:'Open the same dedicated Pudge campaign and prepare both pledges before marking ready. At the shared start, submit each pledge once. Record whether a stale campaign input required a refresh or rebuild and which transaction committed.',
  },
  'paired-check':{
    title:'Paired application check',
    roles:['Tester','Counterparty'],
    instructions:'Agree which application action each participant will attempt. Mark ready after setup and begin at the shared start.',
  },
};
export const scenarioId=z.enum(['crowdcell-pledge','paired-check']);
const participant=z.object({user:z.uuid(),ready:z.boolean(),outcome:z.string().max(800).optional(),hash:txHash.optional(),observedAt:z.number().optional()});
export const coordinatedState=z.object({
  roles:z.tuple([participant.nullable(),participant.nullable()]),
  observerHash:txHash.optional(),
  observerResult:z.object({status:z.string(),confirmations:z.number(),observedAt:z.number()}).optional(),
  releaseAt:z.number().optional(),
});
type State=z.infer<typeof coordinatedState>;
type Event={kind:'join'|'ready'|'record'|'observe';role:0|1;outcome?:string;hash?:string};

export function updateCoordination(state:State,user:string,event:Event,now:number):State {
  const next=structuredClone(state);
  const current=next.roles[event.role];
  if(event.kind==='join'){
    if(current || next.releaseAt || (event.role===1&&next.observerHash) || next.roles.some(role=>role?.user===user)){
      throw new Error('This role is unavailable.');
    }
    next.roles[event.role]={user,ready:false};
    return next;
  }
  if(current?.user!==user) throw new Error('Join this role before acting.');
  if(event.kind==='ready'){
    if(next.releaseAt) return next;
    current.ready=true;
    if(next.roles[0]?.ready && (next.roles[1]?.ready || next.observerHash)) next.releaseAt=now+15_000;
  }
  if(event.kind==='record'){
    if(!next.releaseAt || now<next.releaseAt || current.observedAt) throw new Error('Wait for the shared start. Each role records one outcome.');
    current.outcome=z.string().trim().min(1).max(800).parse(event.outcome);
    current.hash=event.hash;
    current.observedAt=now;
  }
  return next;
}

export async function openCoordination(user:string,project:string,packId:string,scenario:z.infer<typeof scenarioId>,observerHash?:string,database=db) {
  if(scenario==='crowdcell-pledge'&&observerHash) throw new Error('Concurrent pledging requires two pledgers.');
  return database.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`coordinated:${user}`}, 0))`);
    await lockProjectPermission(tx,user,project,'publish');
    const room=await readPublicTrialPack(packId,tx,true);
    if(room?.pack.state!=='published'||room.definition.product.id!==project||!room.pack.publishedVersion) throw new Error('Choose a published trial.');
    const [recent]=await tx.select({total:count()}).from(coordinatedTrials).where(and(
      eq(coordinatedTrials.organizerId,user),gt(coordinatedTrials.createdAt,new Date(Date.now()-3600_000))));
    if(recent.total>=10) throw new Error('Hourly coordination limit reached.');
    const id=randomUUID();
    await tx.insert(coordinatedTrials).values({id,packId,packVersion:room.pack.publishedVersion,organizerId:user,scenario,
      state:{roles:[null,null],observerHash}});
    return id;
  });
}

export async function changeCoordination(id:string,user:string,event:Event,database=db) {
  return database.transaction(async tx=>{
    const [run]=await tx.select().from(coordinatedTrials).where(eq(coordinatedTrials.id,id)).for('update');
    if(!run) throw new Error('Coordinated session unavailable.');
    const state=coordinatedState.parse(run.state);
    const now=Date.now();
    if(now-run.createdAt.getTime()>7*86400_000) throw new Error('This coordinated session has expired.');
    if(event.kind==='observe'){
      if((run.organizerId!==user && !state.roles.some(role=>role?.user===user))||!state.observerHash||!state.releaseAt||
        now<state.releaseAt||state.observerResult?.status==='committed'||
        (state.observerResult&&now-state.observerResult.observedAt<15_000)) return;
      const result=await inspectPudgeTransaction(state.observerHash).catch(()=>({status:'unavailable',confirmations:0}));
      state.observerResult={status:result.status,confirmations:result.confirmations,observedAt:Date.now()};
      await tx.update(coordinatedTrials).set({state}).where(eq(coordinatedTrials.id,id));
      return;
    }
    await tx.update(coordinatedTrials).set({state:updateCoordination(state,user,event,now)}).where(eq(coordinatedTrials.id,id));
  });
}
