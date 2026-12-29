export type StartRefusal={reason:'turn'|'full'|'day'|'returning'|'hurry'|'paused';places?:number;waitMinutes?:number;opensAt?:string};

/** A start that was turned away for a reason the visitor should hear. Throwing it rolls the whole start back. */
export class StartRefused extends Error {
  constructor(readonly refusal:StartRefusal) {super(`Trial start refused: ${refusal.reason}`);}
}

export const minutesUntil=(date:Date,now=Date.now())=>Math.max(1,Math.ceil((date.getTime()-now)/60_000));
export const nextUtcDay=(now=new Date())=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1));

const wait=(minutes?:number)=>minutes?`Try again in about ${minutes} minute${minutes===1?'':'s'}.`:'Please try again later.';

/** Why the trial didn't start and when to come back. `clock` shows a time the way the visitor's own device does. */
export function refusalText({reason,places,waitMinutes,opensAt}:StartRefusal,clock=(iso:string)=>new Date(iso).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})) {
  switch(reason){
    case 'turn':return `A trial was just started on this internet connection. ${wait(waitMinutes)}`;
    case 'full':return `${places===1?'The only place is':places?`All ${places} places are`:'Every place is'} taken right now. ${wait(waitMinutes)}`;
    case 'day':return `${places===1?'Today’s only trial is':`Today’s ${places?`${places} trials`:'trials'} are all`} used. ${opensAt?`More open at ${clock(opensAt)}.`:'More open tomorrow.'}`;
    case 'returning':return `Test CKB from earlier trials is still coming back. ${wait(waitMinutes)}`;
    case 'hurry':return 'That was a lot of tries. Wait a minute, then try again.';
    case 'paused':return 'New trials are paused while Trycove checks its test wallet. Please try again later.';
  }
}
