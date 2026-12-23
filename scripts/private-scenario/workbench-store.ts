import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';

export async function assertNoRecordedProcesses(directory:string) {
  const previous=await readFile(join(directory,'processes.json'),'utf8').catch(error=>{
    if (error.code!=='ENOENT') throw error;
    return '[]';
  });
  for (const pid of JSON.parse(previous) as number[]) {
    if (!Number.isInteger(pid)||pid<1) throw new Error('Invalid devnet process record.');
    try {process.kill(pid,0);}
    catch(error) {if ((error as NodeJS.ErrnoException).code==='ESRCH') continue;throw error;}
    throw new Error('A native process recorded for this generation is still running.');
  }
}

export function lockDatabase(filename:string) {
  const db=new DatabaseSync(filename);
  try {db.exec('PRAGMA busy_timeout=100; BEGIN EXCLUSIVE');}
  catch (error) {db.close();throw error;}
  return ()=>{db.exec('ROLLBACK');db.close();};
}

export function openWorkbenchStore(root:string) {
  const release=lockDatabase(join(root,'worker-lock.sqlite'));
  const db=new DatabaseSync(join(root,'workbench.sqlite'));
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
    const {user_version:version}=db.prepare('PRAGMA user_version').get()!;
    if (version===0) db.exec(`
      BEGIN;
      CREATE TABLE leases(owner TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(length(payload)<=65536));
      CREATE TABLE receipts(owner TEXT NOT NULL REFERENCES leases(owner) ON DELETE CASCADE,
        generation TEXT NOT NULL, receipt TEXT NOT NULL CHECK(length(receipt)<=32768),
        sequence INTEGER PRIMARY KEY, UNIQUE(owner,generation));
      PRAGMA user_version=1;
      COMMIT;`);
    if (version===0||version===1) db.exec(`
      BEGIN;
      CREATE TABLE generation_journals(owner TEXT NOT NULL REFERENCES leases(owner) ON DELETE CASCADE,
        generation TEXT NOT NULL, payload TEXT NOT NULL CHECK(length(payload)<=65536), PRIMARY KEY(owner,generation));
      INSERT INTO generation_journals SELECT owner,json_extract(payload,'$.generation'),payload FROM leases;
      PRAGMA user_version=2;
      COMMIT;`);
    else if (version!==2) throw new Error('Unsupported workbench storage version.');
  } catch(error) {db.close();release();throw error;}
  const write=db.prepare('INSERT INTO leases VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload');
  const writeGeneration=db.prepare('INSERT INTO generation_journals VALUES (?,?,?) ON CONFLICT(owner,generation) DO UPDATE SET payload=excluded.payload');
  const addReceipt=db.prepare('INSERT INTO receipts(owner,generation,receipt) VALUES (?,?,?) ON CONFLICT(owner,generation) DO NOTHING');
  return {
    records:()=>db.prepare('SELECT owner,payload FROM leases').all() as {owner:string;payload:string}[],
    save(owner:string,generation:string,payload:string,receipt?:string) {
      db.exec('BEGIN IMMEDIATE');
      try {
        write.run(owner,payload);
        writeGeneration.run(owner,generation,payload);
        if (receipt) addReceipt.run(owner,generation,receipt);
        db.exec('COMMIT');
      } catch(error) {db.exec('ROLLBACK');throw error;}
    },
    receipt(owner:string,generation:string) {
      return db.prepare('SELECT receipt FROM receipts WHERE owner=? AND generation=?').get(owner,generation)?.receipt as string|undefined;
    },
    history(owner:string) {
      return db.prepare('SELECT receipt FROM receipts WHERE owner=? ORDER BY sequence').all(owner).map(row=>row.receipt as string);
    },
    generations(owner:string) {
      return Number(db.prepare('SELECT count(*) AS count FROM generation_journals WHERE owner=?').get(owner)?.count);
    },
    close(){db.close();release();},
  };
}
