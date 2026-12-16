'use server';

import {revalidatePath} from 'next/cache';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {requireUser} from '../../../lib/authorization';
import {changeCoordination,openCoordination,scenarioId} from '../../../lib/trials/coordinated';
import {trialSlug} from '../../../lib/trials/room-definitions';
import {txHash} from '../../../lib/trials/pudge-chain';

export async function createCoordinatedTrial(project:string,_:string,form:FormData) {
  if(process.env.TRYCOVE_COORDINATED_TRIALS!=='1') return 'Coordinated trials are unavailable.';
  let id:string;
  try {
    const user=await requireUser();
    const hash=form.get('observerHash');
    id=await openCoordination(user.id,project,trialSlug.parse(form.get('packId')),
      scenarioId.parse(form.get('scenario')),hash?txHash.parse(hash):undefined);
  } catch {
    return 'Choose a published trial you own. The optional Pudge observer is available for paired checks.';
  }
  redirect('/trials/coordinated/'+id);
}

export async function updateCoordinatedTrial(id:string,role:0|1,kind:'join'|'ready'|'record'|'observe',_:string,form:FormData) {
  if(process.env.TRYCOVE_COORDINATED_TRIALS!=='1') return 'Coordinated trials are unavailable.';
  try {
    z.uuid().parse(id);
    const user=await requireUser();
    const hash=form.get('hash');
    await changeCoordination(id,user.id,{kind,role,
      outcome:kind==='record'?z.string().trim().min(1).max(800).parse(form.get('outcome')):undefined,
      hash:hash?txHash.parse(hash):undefined});
    revalidatePath('/trials/coordinated/'+id);
    return '';
  } catch {
    return 'That action is unavailable. Check your role, start time or transaction hash, then refresh.';
  }
}
