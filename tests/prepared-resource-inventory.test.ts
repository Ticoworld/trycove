import {describe,expect,it} from 'vitest';
import {countPreparedResourceStates,preparedResourceState} from '../lib/trials/prepared-resource-inventory';

const now=new Date('2026-11-29T12:00:00.000Z');
const resource=(overrides:Partial<Parameters<typeof preparedResourceState>[0]>={})=>({
 assignedSessionId:null,expiresAt:null,retired:false,enabled:true,providerReady:true,...overrides,
});

describe('prepared resource inventory states',()=>{
 it('separates usable, allocated, disabled, unavailable, expired and retired resources',()=>{
  const resources=[
   resource(),
   resource({assignedSessionId:'active',expiresAt:new Date(now.getTime()+1000),retired:true}),
   resource({enabled:false,providerReady:false}),
   resource({providerReady:false}),
   resource({assignedSessionId:'expired',expiresAt:new Date(now.getTime()-1000)}),
   resource({retired:true,enabled:false}),
  ];
  expect(countPreparedResourceStates(resources,true,now)).toEqual({available:1,allocated:1,disabled:1,unavailable:1,expired:1,retired:1});
  expect(preparedResourceState(resources[2],true,now)).toBe('disabled');
 });
 it('does not call a generic unintegrated resource unavailable because providerReady is false',()=>{
  expect(preparedResourceState(resource({providerReady:false}),false,now)).toBe('available');
 });
});
