import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Client} from 'pg';

const signature=Buffer.from('TrycovePG1');

async function main() {
  const [operation,archivePath]=process.argv.slice(2);
  const keyPath=process.env.TRYCOVE_BACKUP_KEY_FILE;
  const databaseUrl=process.env.TRYCOVE_ARCHIVE_DATABASE_URL;
  if(!archivePath||!keyPath||!databaseUrl||!['backup','restore','restore-cms'].includes(operation)) {
    throw new Error('Set TRYCOVE_BACKUP_KEY_FILE and TRYCOVE_ARCHIVE_DATABASE_URL, then choose backup, restore or restore-cms and an archive path.');
  }
  const database=new URL(databaseUrl);
  if(!['postgres:','postgresql:'].includes(database.protocol)||database.hostname.includes('-pooler')) throw new Error('Use a direct PostgreSQL connection.');
  if(operation!=='backup'&&!['127.0.0.1','localhost','[::1]'].includes(database.hostname)) throw new Error('Restore requires an empty local rehearsal database.');
  const key=operation==='restore-cms'?null:await readFile(keyPath);
  if(key&&key.length!==32) throw new Error('The backup key must contain exactly 32 random bytes.');
  const directory=await mkdtemp(join(tmpdir(),'trycove-pg-'));
  const dump=join(directory,'app.dump');
  const archive=resolve(archivePath);
  const binary=(name:string)=>process.env.TRYCOVE_PG_BIN?join(process.env.TRYCOVE_PG_BIN,name):name;
  const env={...process.env,PGHOST:database.hostname,PGPORT:database.port||'5432',
    PGUSER:decodeURIComponent(database.username),PGPASSWORD:decodeURIComponent(database.password),
    PGDATABASE:decodeURIComponent(database.pathname.slice(1)),PGSSLMODE:operation==='backup'?'verify-full':'disable',
    PGSSLROOTCERT:operation==='backup'?(process.env.PGSSLROOTCERT||'system'):undefined,PSQL_PAGER:''};
  try {
    if(operation==='backup'&&key) {
      execFileSync(binary('pg_dump'),['--no-password','--format=custom','--schema=public','--no-owner','--no-acl','--file',dump],{env,stdio:['ignore','ignore','inherit']});
      const iv=randomBytes(12);
      const cipher=createCipheriv('aes-256-gcm',key,iv);
      cipher.setAAD(signature);
      const ciphertext=Buffer.concat([cipher.update(await readFile(dump)),cipher.final()]);
      await mkdir(dirname(archive),{recursive:true});
      await writeFile(archive,Buffer.concat([signature,iv,cipher.getAuthTag(),ciphertext]),{flag:'wx',mode:0o600});
    } else {
      if(key) {
        const encrypted=await readFile(archive);
        if(!encrypted.subarray(0,signature.length).equals(signature)) throw new Error('Unknown backup format.');
        const prefix=signature.length;
        const decipher=createDecipheriv('aes-256-gcm',key,encrypted.subarray(prefix,prefix+12));
        decipher.setAAD(signature);
        decipher.setAuthTag(encrypted.subarray(prefix+12,prefix+28));
        await writeFile(dump,Buffer.concat([decipher.update(encrypted.subarray(prefix+28)),decipher.final()]),{mode:0o600});
      } else {
        execFileSync(process.env.TRYCOVE_OPENSSL_BIN||'openssl',['cms','-decrypt','-binary','-inform','DER',
          '-in',archive,'-inkey',resolve(keyPath),'-out',dump],{stdio:['ignore','ignore','inherit']});
      }
      const client=new Client({connectionString:databaseUrl});
      await client.connect();
      try {
        const existing=await client.query("select 1 from pg_class where relnamespace='public'::regnamespace limit 1");
        if(existing.rowCount) throw new Error('The rehearsal database public schema must be empty.');
      } finally {await client.end();}
      const toc=execFileSync(binary('pg_restore'),['--list',dump],{encoding:'utf8'});
      const restoreList=join(directory,'restore.list');
      await writeFile(restoreList,toc.split(/\r?\n/).filter(line=>!/^\d+; \d+ \d+ SCHEMA - public /.test(line)).join('\n'));
      const sqlPath=join(directory,'restore.sql');
      execFileSync(binary('pg_restore'),['--no-owner','--no-acl','--use-list',restoreList,'--file',sqlPath,dump],{env,stdio:['ignore','ignore','inherit']});
      // Neon includes a column version attribute that upstream PostgreSQL does not implement.
      let copying=false;
      const portable=(await readFile(sqlPath,'utf8')).split('\n').filter(line=>{
        if(copying) {
          if(line.trimEnd()==='\\.') copying=false;
          return true;
        }
        if(/^COPY .* FROM stdin;\r?$/.test(line)) copying=true;
        return !/^ALTER TABLE ONLY .* ALTER COLUMN .* SET \(pg_attver=\d+\);\r?$/.test(line);
      });
      await writeFile(sqlPath,portable.join('\n'));
      execFileSync(binary('psql'),['--no-password','--no-psqlrc','--single-transaction','--set','ON_ERROR_STOP=1','--file',sqlPath],{env,stdio:['ignore','ignore','inherit']});
    }
    console.log(`Database ${operation} verified.`);
  } finally {await rm(directory,{recursive:true,force:true});}
}

main().catch(error=>{console.error(error instanceof Error?error.message:'Database archive failed.');process.exitCode=1;});
