/** What the prepared-wallet page knows about one session, as the server reports it. */
export type WalletApproval={kind:'connect'|'payment';state:'pending'|'approved'|'rejected';hash:string|null};
export type WalletSession={
  funding:'reserved'|'paid'|'cancelled';resourceId:string;expiresAt:string|null;open:boolean;
  approvals:WalletApproval[];campaign:{title:string;capacity:string}|null;signed:boolean;recovered:boolean;
  receipt:{status:string;hash:string;confirmations:number;campaignUrl:string|null}|null;
  accounting:{retainedShannons:string;recoveredShannons:string;creationFeeShannons:string;recoveryFeeShannons:string;sweepTx:string|null}|null;
};
export type WalletStage='funding'|'connect'|'create'|'sending'|'done'|'closed';

/** The step on screen always follows from wallet and chain state. Nothing here depends on the tester pressing Next. */
export function walletStage(session:WalletSession,connected:boolean):WalletStage {
  const payment=session.approvals.find(item=>item.kind==='payment');
  if(session.receipt?.status==='verified')return 'done';
  if(payment?.state==='approved'&&(session.open||session.signed))return 'sending';
  if(!session.open)return 'closed';
  if(session.funding!=='paid')return 'funding';
  if(payment?.state==='pending')return 'create';
  return connected?'create':'connect';
}

export type SendStep={id:string;label:string;state:'done'|'now'|'next'};

/** The approved transaction's journey, in the order it happens. */
export function sendSteps(session:WalletSession):SendStep[] {
  const receipt=session.receipt;
  const onChain=receipt?.status==='committed'||receipt?.status==='verified';
  const sent=onChain||receipt?.status==='pending'||receipt?.status==='proposed';
  const confirmed=receipt?.status==='verified';
  const reached=confirmed?4:onChain?3:sent?2:session.signed?1:0;
  const labels=['Signing with your trial wallet','Sending to Pudge','Waiting for a block',
    onChain?`${receipt!.confirmations} of 6 confirmations`:'6 confirmations'];
  return [{id:'approved',label:'You approved it',state:'done'},...labels.map((label,index):SendStep=>
    ({id:String(index),label,state:index<reached?'done':index===reached?'now':'next'}))];
}

/** Trycove sends the approved transaction itself when nobody else has. The hash is fixed, so this can never create a second one. */
export function needsResume(session:WalletSession,waitedMs:number,applicationWaiting:boolean) {
  const payment=session.approvals.find(item=>item.kind==='payment');
  if(!session.open||payment?.state!=='approved'||!payment.hash)return false;
  if(session.receipt&&session.receipt.status!=='unknown')return false;
  return waitedMs>=(applicationWaiting?20_000:0);
}
