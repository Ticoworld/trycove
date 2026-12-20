import Link from 'next/link';
import {and,desc,eq,inArray} from 'drizzle-orm';
import {db} from '../../lib/db';
import {coordinatedTrials} from '../../lib/schema';
import {scenarios} from '../../lib/trials/coordinated';
import {ActionForm} from '../account/action-form';
import {createCoordinatedTrial} from '../trials/coordinated/actions';

export async function CoordinationPanel({project,user,rooms}:{project:string;user:string;rooms:{id:string;name:string;live:boolean}[]}) {
  const live=rooms.filter(room=>room.live);
  const runs=rooms.length?await db.select().from(coordinatedTrials)
    .where(and(eq(coordinatedTrials.organizerId,user),inArray(coordinatedTrials.packId,rooms.map(room=>room.id)))).orderBy(desc(coordinatedTrials.createdAt)).limit(20):[];
  return <section className="card stack">
    <h2>Coordinated testing</h2>
    {live.length>0&&<ActionForm action={createCoordinatedTrial.bind(null,project)} className="stack">
      <label>Published trial <select name="packId">{live.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
      <label>Scenario <select name="scenario">{Object.entries(scenarios).map(([id,scenario])=><option key={id} value={id}>{scenario.title}</option>)}</select></label>
      <label>Optional Pudge transaction for the paired-check observer <input name="observerHash" pattern="0x[0-9a-fA-F]{64}" maxLength={66}/></label>
      <button className="button">Create coordinated session</button>
    </ActionForm>}
    {runs.map(run=><Link key={run.id} href={'/trials/coordinated/'+run.id}>
      {scenarios[run.scenario].title} · {run.createdAt.toISOString().slice(0,10)}
    </Link>)}
  </section>;
}
