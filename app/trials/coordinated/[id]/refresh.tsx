'use client';

import {useRouter} from 'next/navigation';
import {useEffect,useState} from 'react';

export function SharedStart({startsAt,observe,active}:{startsAt?:number;observe?:()=>Promise<void>;active:boolean}) {
  const router=useRouter();
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{
    if(!active) return;
    const tick=window.setInterval(()=>setNow(Date.now()),1000);
    const refresh=window.setInterval(()=>{if(!document.hidden) router.refresh();},3000);
    return ()=>{window.clearInterval(tick);window.clearInterval(refresh);};
  },[router,active]);
  const started=startsAt!==undefined && now>=startsAt;
  useEffect(()=>{
    if(!observe || !started || !active) return;
    const check=()=>{if(!document.hidden) void observe().catch(()=>{});};
    check();
    const interval=window.setInterval(check,20000);
    return ()=>window.clearInterval(interval);
  },[observe,started,active]);
  return <p role="status">{!startsAt?'Waiting for roles to become ready.':started?'Shared start reached.':`Shared start in ${Math.ceil((startsAt-now)/1000)} seconds.`}</p>;
}
