import {eq} from 'drizzle-orm';
import {db} from '../db';
import {preparedResources} from '../schema';
import {recoverableWalletProfile} from './recoverable-wallet-profile';
import type {GuidedTrialDefinition} from './room-definitions';

/** How long an unused trial keeps its place after its tester was last seen. */
export const UNUSED_PLACE_MS=15*60_000;

/** The longest one trial can hold a prepared wallet, whatever happens in it. */
export function leaseEnd(session:{startedAt:Date;definitionSnapshot:string}) {
  return new Date(session.startedAt.getTime()+Number(JSON.parse(session.definitionSnapshot).preparedResource?.allocationMinutes??0)*60_000);
}

/** Whether a trial still holds its prepared wallet, so its tester can pick it up again. */
export async function trialOpen({session,definition}:{session:{id:string;completedAt:Date|null};definition:GuidedTrialDefinition},
  database:Pick<typeof db,'select'>=db) {
  if(session.completedAt)return false;
  const [resource]=await database.select().from(preparedResources).where(eq(preparedResources.assignedSessionId,session.id));
  // Other prepared identities are retired as soon as they are handed out, so nobody else can get them.
  const over=resource?.retired&&recoverableWalletProfile(definition);
  return Boolean(!over&&resource?.expiresAt&&resource.expiresAt>new Date());
}

/**
 * Keep a place for someone who is still here. Until the app asks to connect, only the next few minutes are kept.
 * After that the tester keeps the wallet for the whole trial. It never reopens a place that has already been let go.
 */
export async function keepPlace(resource:Pick<typeof preparedResources.$inferSelect,'id'|'expiresAt'|'retired'>,
  session:Parameters<typeof leaseEnd>[0],used:boolean,database:Pick<typeof db,'transaction'>=db) {
  const end=leaseEnd(session).getTime();
  const until=used?end:Math.min(end,Date.now()+UNUSED_PLACE_MS);
  // Pages ask every few seconds, so only write when it adds at least half a minute.
  if(resource.retired||!resource.expiresAt||resource.expiresAt.getTime()>until-30_000)return;
  await database.transaction(async tx=>{
    // Ending a trial takes the same lock. The spare second covers servers whose clocks differ slightly.
    const [current]=await tx.select().from(preparedResources).where(eq(preparedResources.id,resource.id)).for('update');
    if(!current?.expiresAt||current.retired||current.expiresAt.getTime()<=Date.now()+1000||current.expiresAt.getTime()>=until)return;
    await tx.update(preparedResources).set({expiresAt:new Date(until)}).where(eq(preparedResources.id,resource.id));
  });
}
