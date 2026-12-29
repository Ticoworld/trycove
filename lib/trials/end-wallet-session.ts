import {and,eq} from 'drizzle-orm';
import {db} from '../db';
import {preparedResources,quotaCellApprovals,recoverableTrialWallets} from '../schema';

/**
 * Close a prepared wallet before its time. That frees its place at once, cancels a payout nobody has signed yet and
 * lets recovery sweep the rest. Approvals take the same row lock, so a trial can never end under an approved payment.
 */
export function endWalletSession(sessionId:string,database:Pick<typeof db,'transaction'>=db):Promise<'ended'|'approved'|'missing'> {
  return database.transaction(async tx=>{
    const [resource]=await tx.select().from(preparedResources).where(eq(preparedResources.assignedSessionId,sessionId)).for('update');
    const [wallet]=resource?await tx.select({id:recoverableTrialWallets.resourceId}).from(recoverableTrialWallets)
      .where(eq(recoverableTrialWallets.resourceId,resource.id)):[];
    if(!wallet)return 'missing';
    const now=new Date();
    if(resource.retired||!resource.expiresAt||resource.expiresAt<=now)return 'ended';
    const [approved]=await tx.select({hash:quotaCellApprovals.hash}).from(quotaCellApprovals).where(and(eq(quotaCellApprovals.sessionId,sessionId),
      eq(quotaCellApprovals.kind,'payment'),eq(quotaCellApprovals.state,'approved')));
    if(approved)return 'approved';
    await tx.update(preparedResources).set({expiresAt:now}).where(eq(preparedResources.id,resource.id));
    return 'ended';
  });
}
