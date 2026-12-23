import {readFile,readdir,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {Script,type ScriptLike} from '@ckb-ccc/core';
import {startDevnet,resumeDevnet} from './devnet';
import {assertNoRecordedProcesses,lockDatabase} from './workbench-store';

type Message={binary:string;directory:string;generation:string;sponsor:ScriptLike;capacity:string;expires:number};
let stopped=false;
let pending:Promise<Awaited<ReturnType<typeof startDevnet>>>|undefined;
let release:(()=>void)|undefined;
let timer:NodeJS.Timeout|undefined;
let audit:NodeJS.Timeout|undefined;
let cleanup:Promise<void>|undefined;
let processRecord:string|undefined;

function close() {
  stopped=true;
  return cleanup??=(async()=>{
    clearTimeout(timer);
    clearInterval(audit);
    const chain=await pending?.catch(()=>undefined);
    try {
      await chain?.close();
      if (processRecord) await rm(processRecord,{force:true});
    }
    finally {release?.();}
    if (process.connected) process.disconnect();
  })();
}

async function diskUsage(directory:string):Promise<number> {
  let bytes=0;
  for (const entry of await readdir(directory,{withFileTypes:true})) {
    const path=join(directory,entry.name);
    if (entry.isDirectory()) bytes+=await diskUsage(path);
    if (entry.isFile()) bytes+=(await stat(path)).size;
    if (bytes>768*1024*1024) break;
  }
  return bytes;
}

process.on('disconnect',()=>void close().catch(()=>{process.exitCode=1;}));
process.once('SIGINT',()=>void close().catch(()=>{process.exitCode=1;}));
process.once('SIGTERM',()=>void close().catch(()=>{process.exitCode=1;}));
process.on('message',(input:Message|'close')=>{
  if (input==='close') {void close().catch(()=>{process.exitCode=1;});return;}
  if (pending||stopped) return;
  const {binary,directory,generation,capacity,expires}=input;
  const sponsor=Script.from(input.sponsor);
  const marker=join(directory,'chain-ready');
  pending=(async()=>{
    for (let attempt=0; !release; attempt++) {
      if (stopped||attempt>=80) throw new Error('Previous generation supervisor is still active.');
      try {release=lockDatabase(join(directory,'guardian.sqlite'));}
      catch {await new Promise(resolve=>setTimeout(resolve,150));}
    }
    const ready=await readFile(marker,'utf8').catch(error=>{
      if (error.code!=='ENOENT') throw error;
      return '';
    });
    if (stopped) throw new Error('Supervisor stopped.');
    if (await diskUsage(directory)>768*1024*1024) throw new Error('The devnet disk budget was exceeded.');
    const markerPath=join(directory,'processes.json');
    await assertNoRecordedProcesses(directory);
    const chain=ready?await resumeDevnet(binary,directory,sponsor,BigInt(capacity)):
      await startDevnet(binary,directory,generation,sponsor,BigInt(capacity));
    try {
      if (ready&&chain.genesis!==ready) throw new Error('The stored chain differs from its generation marker.');
      processRecord=markerPath;
      await writeFile(markerPath,JSON.stringify(chain.processes.map(child=>child.pid)),{mode:0o600});
      if (!ready) await writeFile(marker,chain.genesis,{flag:'wx',mode:0o600});
    }
    catch(error) {await chain.close();throw error;}
    return chain;
  })();
  timer=setTimeout(()=>void close().catch(()=>{process.exitCode=1;}),Math.max(0,expires+40_000-Date.now()));
  void pending.then(chain=>{
    if (stopped) return;
    const {rpcPort,genesis,seed,dependencyHash}=chain;
    process.send?.({descriptor:{rpcPort,genesis,seed,dependencyHash}});
    audit=setInterval(()=>void diskUsage(directory).then(bytes=>{
      if (bytes>768*1024*1024) return close();
    }).catch(()=>{}),5_000);
    for (const child of chain.processes) child.once('exit',()=>void close().catch(()=>{process.exitCode=1;}));
  }).catch(error=>{
    if (process.connected) process.send?.({error:String(error.message)},()=>void close());
    else void close();
  });
});
