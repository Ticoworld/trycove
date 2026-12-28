import {describe,expect,it} from 'vitest';
import {needsResume,sendSteps,walletStage,type WalletSession} from '../lib/trials/wallet-session';

const session=(over:Partial<WalletSession>={}):WalletSession=>({funding:'paid',resourceId:'r',expiresAt:null,open:true,approvals:[],
  campaign:null,signed:false,recovered:false,receipt:null,accounting:null,...over});
const approved=[{kind:'connect' as const,state:'approved' as const,hash:null},{kind:'payment' as const,state:'approved' as const,hash:'0x1'}];
const receipt=(status:string,confirmations=0)=>({status,confirmations,hash:'0x1',campaignUrl:null});

describe('prepared wallet session',()=>{
  it('moves on from wallet and chain state alone',()=>{
    expect(walletStage(session({funding:'reserved'}),false)).toBe('funding');
    expect(walletStage(session(),false)).toBe('connect');
    expect(walletStage(session(),true)).toBe('create');
    // A reload loses the Khie peer, but a saved request can still be approved.
    expect(walletStage(session({approvals:[{kind:'payment',state:'pending',hash:'0x1'}]}),false)).toBe('create');
    expect(walletStage(session({approvals:approved}),false)).toBe('sending');
    expect(walletStage(session({approvals:approved,signed:true,receipt:receipt('verified',6)}),false)).toBe('done');
  });
  it('keeps following a signed campaign after the session closes, and says so when none was made',()=>{
    expect(walletStage(session({open:false,approvals:approved,signed:true}),false)).toBe('sending');
    expect(walletStage(session({open:false,approvals:approved}),false)).toBe('closed');
    expect(walletStage(session({open:false,approvals:approved,signed:true,receipt:receipt('verified',6)}),false)).toBe('done');
  });
  it('shows one current step for every point after approval',()=>{
    const now=(over:Partial<WalletSession>)=>sendSteps(session({approvals:approved,...over})).filter(step=>step.state==='now').map(step=>step.label);
    expect(now({})).toEqual(['Signing with your trial wallet']);
    expect(now({signed:true,receipt:receipt('unknown')})).toEqual(['Sending to Pudge']);
    expect(now({signed:true,receipt:receipt('proposed')})).toEqual(['Waiting for a block']);
    expect(now({signed:true,receipt:receipt('committed',2)})).toEqual(['2 of 6 confirmations']);
    expect(now({signed:true,receipt:receipt('verified',6)})).toEqual([]);
  });
  it('gives a waiting application first chance to send, then takes over, and never resends what Pudge has seen',()=>{
    const waiting=session({approvals:approved,signed:true,receipt:receipt('unknown')});
    expect(needsResume(waiting,5_000,true)).toBe(false);
    expect(needsResume(waiting,20_000,true)).toBe(true);
    expect(needsResume(waiting,0,false)).toBe(true);
    for(const status of ['pending','proposed','committed','unavailable','checking'])
      expect(needsResume({...waiting,receipt:receipt(status)},60_000,false)).toBe(false);
    expect(needsResume(session({approvals:[{...approved[1],state:'pending'}]}),60_000,false)).toBe(false);
    expect(needsResume({...waiting,open:false},60_000,false)).toBe(false);
  });
});
