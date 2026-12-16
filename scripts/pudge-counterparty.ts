import {eq} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../lib/db';
import {coordinatedTrials} from '../lib/schema';
import {changeCoordination,coordinatedState} from '../lib/trials/coordinated';

async function main() {
  if(!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to the coordinated session database.');
  const id=z.uuid().parse(process.argv[2]);
  const [run]=await db.select({organizer:coordinatedTrials.organizerId,state:coordinatedTrials.state})
    .from(coordinatedTrials).where(eq(coordinatedTrials.id,id));
  if(!run||!coordinatedState.parse(run.state).observerHash) throw new Error('This session has no configured Pudge observer.');
  await changeCoordination(id,run.organizer,{kind:'observe',role:0});
  const [result]=await db.select({state:coordinatedTrials.state}).from(coordinatedTrials).where(eq(coordinatedTrials.id,id));
  console.log(coordinatedState.parse(result.state).observerResult??'Waiting for the shared start.');
}

main().then(()=>process.exit(0)).catch(error=>{console.error(error instanceof Error?error.message:'Pudge observation failed.');process.exit(1);});
