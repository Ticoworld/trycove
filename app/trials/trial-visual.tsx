'use client';
import {useEffect, useRef, useState} from 'react';

/** A product as a buoy riding in the water: its logo painted on the front, or its first letter on clear glass when there is no logo. */
export function TrialMark({name, logo, className = ''}: {name: string; logo?: string; className?: string}) {
  const [failed, setFailed] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    setFailed(Boolean(image.current?.complete && image.current.naturalWidth === 0));
  }, [logo]);
  return logo && !failed
    ? <span className={`trial-mark ${className}`}><span><img ref={image} src={logo} alt="" width="70" height="70" decoding="async" onError={() => setFailed(true)}/></span></span>
    : <span className={`trial-mark is-blank ${className}`} aria-hidden="true"><span><b>{[...name.replace(/^[^\p{L}\p{N}]+/u, '')][0]?.toUpperCase() ?? '·'}</b></span></span>;
}
