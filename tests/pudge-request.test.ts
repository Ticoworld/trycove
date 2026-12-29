import {readdir,readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import * as schema from '../lib/schema';

const fixture=vi.hoisted(()=>({database:null as unknown}));
vi.mock('../lib/db',()=>({get db(){return fixture.database;}}));
vi.mock('../app/builder/pudge-actions',()=>({requestPudge:async()=>''}));
vi.mock('../app/trials/rooms/[packId]/sessions/[sessionId]/pudge-refresh',()=>({PudgeRefresh:()=>null}));
const {PudgeRequest}=await import('../app/trials/rooms/[packId]/sessions/[sessionId]/pudge-request');

const local=new PGlite();
beforeAll(async()=>{
  for(const name of (await readdir('migrations')).filter(name=>name.endsWith('.sql')).sort())await local.exec(await readFile('migrations/'+name,'utf8'));
  fixture.database=drizzle(local,{schema});
},120_000);
afterAll(()=>local.close());

it('opens a trial whose version is not a whole number, which can have no funding pool',async()=>{
  const props={packId:'owl-pilot-ux',sessionId:'session',finished:false};
  expect(await PudgeRequest({...props,version:Number('1.0.0')})).toBeNull();
  expect(await PudgeRequest({...props,version:1})).toBeNull();
});
