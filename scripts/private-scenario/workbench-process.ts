import {fork} from 'node:child_process';
import {mkdir,rm,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import type {Script} from '@ckb-ccc/core';
import {connectDevnet,type DevnetDescriptor} from './devnet';
import {assertNoRecordedProcesses,lockDatabase} from './workbench-store';

export function generationDirectory(root:string,generation:string) {
  if (!/^[0-9a-f-]{36}$/.test(generation)) throw new Error('Invalid generation ID.');
  return join(root,generation);
}

export async function removeGeneration(directory:string) {
  let release:()=>void;
  for (let attempt=0;;attempt++) {
    try {release=lockDatabase(join(directory,'guardian.sqlite'));break;}
    catch(error) {
      if ((error as NodeJS.ErrnoException).code==='ENOENT') return;
      const present=await stat(directory).then(()=>true,e=>{
        if (e.code==='ENOENT') return false;
        throw e;
      });
      if (!present) return;
      if (attempt===80) throw error;
      await new Promise(resolve=>setTimeout(resolve,150));
    }
  }
  try {await assertNoRecordedProcesses(directory);}
  finally {release();}
  await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:250});
}

export async function guardedDevnet(input:{binary:string;directory:string;generation:string;sponsor:Script;capacity:bigint;expires:number}) {
  await mkdir(input.directory,{recursive:true,mode:0o700});
  const child=fork(resolve('scripts/private-scenario/workbench-guardian.ts'),[],{
    execArgv:['--import','tsx'],windowsHide:true,stdio:['ignore','inherit','inherit','ipc'],
  });
  const ended=new Promise<void>(resolve=>child.once('exit',()=>resolve()));
  const close=async()=>{
    if (child.connected) child.send('close',()=>{});
    await ended;
  };
  try {
    const descriptor=await new Promise<DevnetDescriptor>((resolve,reject)=>{
      child.once('error',reject);
      child.once('exit',()=>reject(new Error('The devnet supervisor stopped.')));
      child.once('message',(message:{descriptor?:DevnetDescriptor;error?:string})=>{
        if (message.descriptor) resolve(message.descriptor);
        else reject(new Error(message.error??'Invalid devnet supervisor reply.'));
      });
      child.send({...input,capacity:input.capacity.toString()},error=>{if(error)reject(error);});
    });
    return {...connectDevnet(descriptor,input.sponsor),close,ended};
  } catch(error) {await close();throw error;}
}
