import Link from 'next/link';
import {publicPageMetadata} from '../metadata';
import styles from './about.module.css';

export const metadata = publicPageMetadata(
  'About Trycove',
  'A chart of what people have built on CKB, and a way to try it and tell the builder what happened.',
);

/** The four kinds of thing on this site, and how far each one can be trusted. */
const WORDS = [
  ['Listed', 'We found it. It may not work today.'],
  ['Idea', 'Two projects might fit. Nobody has agreed to anything.'],
  ['Report', 'One person’s account. We don’t check who they are.'],
  ['Technical run', 'Proves what its record says, and nothing more.'],
] as const;

export default function AboutPage() {
  return <div className="bleed">
    <section className={styles.top}>
      <h1>You can’t see the bottom from the boat.</h1>
      <p>Plenty has been built on CKB. Little of it has been tried by a stranger. Trycove lets anyone try an app in a few guided steps, then tell its builder how it went.</p>
      <div className="bar"><Link className="button" href="/trials">Try an app</Link><Link className="button secondary" href="/account">List your app</Link></div>
    </section>
    <section className={styles.deep}>
      <h2 className="sr-only">What our words mean</h2>
      <dl className={styles.down}>{WORDS.map(([word, meaning]) => <div key={word}><dt>{word}</dt><dd>{meaning}</dd></div>)}</dl>
    </section>
  </div>;
}
