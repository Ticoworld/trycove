'use client';
import {useSearchParams} from 'next/navigation';
import {useEffect, useState, type MouseEvent, type ReactNode} from 'react';
import styles from './results.module.css';

export type ResultsView = 'feedback' | 'connections' | 'technical';
type Section = {view: ResultsView; label: string; content: ReactNode};
const ANCHOR = {feedback: 'product-testing', connections: 'builder-connections', technical: 'technical-executions'} as const;

/** Only kinds with something in them are passed in, so the switch appears once there is a choice to make. */
export function ResultsTabs({sections, initialView}: {sections: Section[]; initialView: ResultsView}) {
  const known = (wanted: string | null | undefined) => sections.find(section => section.view === wanted)?.view ?? sections[0].view;
  const [view, setView] = useState<ResultsView>(() => known(initialView));
  const locationSearch = useSearchParams()?.toString() ?? '';
  useEffect(() => {
    const sync = () => {
      const url = new URL(window.location.href);
      const anchored = sections.find(section => `#${ANCHOR[section.view]}` === url.hash)?.view;
      setView(known(anchored ?? url.searchParams.get('view')));
    };
    sync();
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the sections are fixed for one server render
  }, [locationSearch]);
  function choose(event: MouseEvent<HTMLAnchorElement>, next: ResultsView) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const url = new URL(window.location.href);
    url.hash = '';
    url.searchParams.set('view', next);
    window.history.pushState(null, '', url);
    setView(next);
  }
  return <>
    {sections.length > 1 && <nav className={`tabs ${styles.tabs}`} aria-label="Kinds of report">{sections.map(section => <a key={section.view} href={`?view=${section.view}`} aria-current={view === section.view ? 'page' : undefined} onClick={event => choose(event, section.view)}>{section.label}</a>)}</nav>}
    {sections.map(section => <div id={ANCHOR[section.view]} key={section.view} hidden={view !== section.view}>{section.content}</div>)}
  </>;
}
