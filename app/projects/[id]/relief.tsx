'use client';
import {useEffect, useRef, type ReactNode} from 'react';

/** Tips the cut-slate model a few degrees as the pointer moves, so you can see it is really made of layers. */
export function Relief({children}: {children: ReactNode}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = box.current, hero = element?.parentElement;
    if (!element || !hero || !matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
    let frame = 0;
    const move = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bounds = hero.getBoundingClientRect();
        element.style.setProperty('--tip-x', String((event.clientX - bounds.left) / bounds.width - 0.5));
        element.style.setProperty('--tip-y', String((event.clientY - bounds.top) / bounds.height - 0.5));
      });
    };
    hero.addEventListener('pointermove', move);
    return () => {
      cancelAnimationFrame(frame);
      hero.removeEventListener('pointermove', move);
    };
  }, []);
  return <div className="relief" ref={box} aria-hidden="true"><div className="relief-world">{children}</div></div>;
}
