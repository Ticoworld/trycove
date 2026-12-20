import Link from 'next/link';
import type {ReactNode} from 'react';

/** The strip under the main navigation that takes you up one level. Always the first thing on the page. */
export function TrailBar({href, children}: {href: string; children: ReactNode}) {
  return <nav className="trail" aria-label="Back"><Link href={href}>Back to {children}</Link></nav>;
}
