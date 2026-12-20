import type {ReactNode} from 'react';
import styles from './lead-line.module.css';

export type Mark = {id: string; label: ReactNode; detail?: ReactNode};

/**
 * A weighted line with a cloth mark for every step, the way sailors measured depth.
 * Give it `at` and the lead hangs at that step, so it sinks as a trial moves on. Leave it out to see the whole line.
 */
export function LeadLine({marks, at, className, label}: {marks: Mark[]; at?: number; className?: string; label?: string}) {
  const moving = at !== undefined;
  return <ol className={[styles.line, moving && styles.moving, className].filter(Boolean).join(' ')} aria-label={label}>
    {marks.map((mark, index) => <li key={mark.id} data-state={!moving ? undefined : index < at ? 'passed' : index === at ? 'here' : 'below'} aria-current={moving && index === at ? 'step' : undefined}>
      <strong>{mark.label}</strong>{mark.detail && <span>{mark.detail}</span>}
    </li>)}
  </ol>;
}
