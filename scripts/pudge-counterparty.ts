import {eq,sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../lib/db';
import {coordinatedTrials} from '../lib/schema';
import {changeCoordination,coordinatedState} from '../lib/trials/coordinated';

async function main() {
  if(!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to the coordinated session database.');
  const id=process.argv[2];
  const runs=await db.select({id:coordinatedTrials.id,organizer:coordinatedTrials.organizerId,state:coordinatedTrials.state})
    .from(coordinatedTrials).where(id?eq(coordinatedTrials.id,z.uuid().parse(id)):sql`
      ${coordinatedTrials.createdAt} > now() - interval '7 days'
      and ${coordinatedTrials.state} ? 'observerHash'
      and case when jsonb_typeof(${coordinatedTrials.state}->'releaseAt')='number'
        then (${coordinatedTrials.state}->>'releaseAt')::numeric <= ${Date.now()} else false end
      and coalesce(${coordinatedTrials.state} #>> '{observerResult,status}','') <> 'committed'
    `).orderBy(sql`${coordinatedTrials.state} #> '{observerResult,observedAt}' nulls first`,coordinatedTrials.createdAt).limit(4);
  if(id&&!runs.some(run=>coordinatedState.parse(run.state).observerHash)) throw new Error('This session has no configured Pudge observer.');
  for(const run of runs) await changeCoordination(run.id,run.organizer,{kind:'observe',role:0});
  console.log(`Processed ${runs.length} Pudge observer session(s).`);
}

main().then(()=>process.exit(0)).catch(error=>{console.error(error instanceof Error?error.message:'Pudge observation failed.');process.exit(1);});
