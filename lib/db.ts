import {PGlite} from '@electric-sql/pglite';
import {drizzle as pgliteDrizzle} from 'drizzle-orm/pglite';
import {drizzle as pgDrizzle} from 'drizzle-orm/node-postgres';
import {Pool} from 'pg';
import * as schema from './schema';
type Database=ReturnType<typeof pgliteDrizzle<typeof schema>>;
const globalDb=globalThis as typeof globalThis & {tcDb?:Database};
function connectionTimeoutMillis() {
 const value=Number(process.env.TRYCOVE_PG_CONNECT_TIMEOUT_MS || 10_000);
 if (!Number.isInteger(value) || value<1_000 || value>30_000) {
  throw new Error('Set TRYCOVE_PG_CONNECT_TIMEOUT_MS between 1000 and 30000.');
 }
 return value;
}
function getDb(): Database {
 if (globalDb.tcDb) return globalDb.tcDb;
 const previewDatabase=process.env.TRYCOVE_MANAGED_PREVIEW_DATABASE_URL;
 if(process.env.TRYCOVE_MANAGED_PREVIEW_REQUIRED==='1'&&!previewDatabase)throw new Error('The isolated room database is unavailable.');
 const connectionString = previewDatabase || process.env.DATABASE_URL;
 const isolatedRoomPreview=!process.env.VERCEL && process.env.TRYCOVE_ROOM_PREVIEW_PGLITE==='1' &&
  process.env.TRYCOVE_ROOM_PREVIEW_HOST && process.env.TRYCOVE_PGLITE_PATH;
 if (!connectionString && !isolatedRoomPreview && (process.env.NODE_ENV === 'production' || process.env.VERCEL)) {
  throw new Error('Hosted Trycove requires DATABASE_URL.');
 }
 if (connectionString) {
  const pool=new Pool({connectionString,max:10,idleTimeoutMillis:60000,keepAlive:true,connectionTimeoutMillis:connectionTimeoutMillis()});
  // node-postgres evicts the idle client. Keep a transport error from taking down the worker.
  pool.on('error',(error:Error&{code?:string})=>console.error('PostgreSQL idle connection failed.',error.code??'UNKNOWN'));
  globalDb.tcDb=pgDrizzle(pool,{schema}) as unknown as Database;
 } else {
  globalDb.tcDb=pgliteDrizzle(new PGlite(process.env.TRYCOVE_PGLITE_PATH ?? './.data/trycove'),{schema});
 }
 return globalDb.tcDb;
}
// Defer PGlite initialization until a request or command actually queries it.
export const db=new Proxy({} as Database,{get(_target,key){const instance=getDb();const value=Reflect.get(instance,key,instance);return typeof value==='function'?value.bind(instance):value}});
