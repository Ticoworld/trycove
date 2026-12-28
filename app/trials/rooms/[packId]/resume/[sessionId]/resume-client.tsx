'use client';

import {useEffect} from 'react';

export function ResumeQuotaCell({path}:{path:string}) {
 useEffect(()=>{window.location.replace(path);},[path]);
 return <p>Opening your private trial. <a href={path}>Continue in Trycove</a></p>;
}
