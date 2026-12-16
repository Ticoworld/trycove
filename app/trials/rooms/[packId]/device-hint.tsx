'use client';

import {useEffect,useState} from 'react';

export function DeviceHint({devices}:{devices:('desktop'|'mobile')[]}) {
  const [screen,setScreen]=useState<'desktop'|'mobile'|null>(null);
  useEffect(()=>{
    const query=window.matchMedia('(max-width: 767px)');
    const update=()=>setScreen(query.matches?'mobile':'desktop');
    update(); query.addEventListener('change',update);
    return ()=>query.removeEventListener('change',update);
  },[]);
  if (!screen || devices.includes(screen)) return null;
  const supported=devices.includes('desktop')?'desktop browser':'mobile device';
  return <p role="status">This screen appears {screen}-sized. The builder supports a {supported} for this trial. Open this link there to use the application. Screen size can be an imperfect guide.</p>;
}
