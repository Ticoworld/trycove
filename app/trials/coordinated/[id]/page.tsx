import Link from 'next/link';
import {notFound} from 'next/navigation';
import {eq} from 'drizzle-orm';
import {z} from 'zod';
import {authenticatedUser} from '../../../../lib/authorization';
import {db} from '../../../../lib/db';
import {coordinatedTrials} from '../../../../lib/schema';
import {changeCoordination,coordinatedState,scenarios} from '../../../../lib/trials/coordinated';
import {readPackVersion} from '../../../../lib/trials/trial-packs';
import {ActionForm} from '../../../account/action-form';
import {updateCoordinatedTrial} from '../actions';
import {SharedStart} from './refresh';

export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false},referrer:'no-referrer'};

export default async function CoordinatedTrial({params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  if(process.env.TRYCOVE_COORDINATED_TRIALS!=='1'||!z.uuid().safeParse(id).success) notFound();
  const user=await authenticatedUser();
  if(!user) return <section className="section stack"><h1>Coordinated trial</h1>
    <p><Link href="/account" target="_blank">Sign in in a new tab</Link> and reload this invitation.</p>
  </section>;
  const [run]=await db.select().from(coordinatedTrials).where(eq(coordinatedTrials.id,id));
  if(!run) notFound();
  const state=coordinatedState.parse(run.state);
  const scenario=scenarios[run.scenario];
  const member=state.roles.some(role=>role?.user===user.id);
  const canRead=user.id===run.organizerId||member;
  const expired=Date.now()-run.createdAt.getTime()>7*86400_000;
  const actionReleased=state.releaseAt!==undefined&&Date.now()>=state.releaseAt;
  const definition=await readPackVersion(run.packId,run.packVersion);
  async function observe() {
    'use server';
    if(process.env.TRYCOVE_COORDINATED_TRIALS!=='1') return;
    const viewer=await authenticatedUser();
    if(viewer) await changeCoordination(id,viewer.id,{kind:'observe',role:0});
  }
  const finished=!!state.roles[0]?.observedAt && (state.observerHash?state.observerResult?.status==='committed':!!state.roles[1]?.observedAt);
  return <section className="section stack" style={{maxWidth:760}}>
    <h1>{scenario.title}</h1>
    <p>{definition.application.name} · Trial version {run.packVersion}</p>
    <p>{scenario.instructions}</p>
    {run.scenario==='crowdcell-pledge'&&<p><strong>Pudge only.</strong> Use a dedicated campaign and confirm the counterparty is using the same campaign before either wallet signs.</p>}
    <p><Link className="button" href={definition.application.url} target="_blank" rel="noreferrer">Open the application</Link></p>
    {expired?<p>This coordinated session has expired.</p>:<SharedStart startsAt={state.releaseAt}
      observe={canRead&&state.observerHash?observe:undefined} active={!finished}/>}
    {state.roles.map((role,index)=>{
      const roleIndex=index as 0|1;
      const own=role?.user===user.id;
      const action=(kind:'join'|'ready'|'record')=>updateCoordinatedTrial.bind(null,id,roleIndex,kind);
      if(index===1&&state.observerHash) return <article key={index} className="card stack">
        <h2>Pudge observer</h2><p>Checks a saved transaction hash after the shared start.</p>
        {canRead&&state.observerResult&&<p>{state.observerResult.status} · {state.observerResult.confirmations} confirmations</p>}
      </article>;
      return <article key={index} className="card stack">
        <h2>{scenario.roles[index]}</h2>
        <p>{role?.observedAt?'Outcome recorded':role?.ready?'Ready':role?'Joined':'Open'}{own?' · Your role':''}</p>
        {!expired&&!role&&!member&&!state.releaseAt&&<ActionForm action={action('join')}><button className="button">Join this role</button></ActionForm>}
        {!expired&&own&&!role.ready&&<ActionForm action={action('ready')}><button className="button">Mark ready</button></ActionForm>}
        {!expired&&own&&actionReleased&&!role.observedAt&&<ActionForm action={action('record')} className="stack">
          <label>What happened? <textarea name="outcome" required maxLength={800}/></label>
          <label>Pudge transaction hash (optional) <input name="hash" pattern="0x[0-9a-fA-F]{64}" maxLength={66}/></label>
          <button className="button">Record outcome</button>
        </ActionForm>}
        {canRead&&role?.outcome&&<p style={{overflowWrap:'anywhere'}}>{role.outcome}</p>}
        {canRead&&role?.hash&&<Link href={'https://pudge.explorer.nervos.org/transaction/'+role.hash}>View participant-supplied transaction</Link>}
      </article>;
    })}
  </section>;
}
