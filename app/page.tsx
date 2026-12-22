import {eq, isNull} from 'drizzle-orm';
import Link from 'next/link';
import {COVE_AREAS, toSheet} from '../lib/chart/cove';
import {getCoveData, type CoveTrial} from '../lib/chart/data';
import {db} from '../lib/db';
import {publicData} from '../lib/public-cache';
import {feedbackListingConsents, handoffReports} from '../lib/schema';
import {ChartLayers} from './components/chart-art';
import {Dive} from './home/dive';
import './home/home.css';
import {publicPageMetadata} from './metadata';

export const dynamic = 'force-dynamic';
export const metadata = publicPageMetadata(
  'Discover, connect and test CKB projects',
  'See what people have built on CKB, try apps that are open for testing, and tell the builders what happened.',
);

const MOST_STEPS = 5;
const steps = (count: number) => `${count} ${count === 1 ? 'step' : 'steps'}`;

/** The trial the page follows down: one with about three steps reads best. */
const pickTrial = (trials: CoveTrial[]): CoveTrial | undefined =>
  [...trials].sort((a, b) => Math.abs(a.steps.length - 3) - Math.abs(b.steps.length - 3) || a.name.localeCompare(b.name))[0];

/** The products somebody has agreed to show a report about in public. */
const productsWithReports = publicData('products-with-reports', async () => {
  const rows = await db.selectDistinct({id: handoffReports.projectId}).from(handoffReports)
    .innerJoin(feedbackListingConsents, eq(handoffReports.id, feedbackListingConsents.reportId))
    .where(isNull(handoffReports.revokedAt));
  return new Set(rows.map(row => row.id));
});

export default async function Home() {
  const [{counts, products, trials}, withReports] = await Promise.all([getCoveData(), productsWithReports()]);
  const featured = pickTrial(trials);
  const reported = featured ? withReports.has(featured.productId) : false;
  const shown = featured?.steps.slice(0, MOST_STEPS) ?? [];
  const areas = COVE_AREAS.map(area => ({
    ...area, count: counts[area.slug] ?? 0,
    products: products.filter(product => product.area === area.slug).map(({id, name}) => ({id, name})),
  }));
  // One light per product, even when it has two trials open, and few enough to read.
  const open = featured ? [featured, ...trials] : trials;
  const lights = open.filter((trial, index) => open.findIndex(other => other.productId === trial.productId) === index).slice(0, 4)
    .map(trial => ({id: trial.id, productId: trial.productId, name: trial.name, note: steps(trial.steps.length), description: trial.description}));
  const middle = toSheet(0, 0);

  return <Dive counts={counts} areas={areas} trials={lights} steps={shown.length} poster={
    <svg viewBox={`${middle.x - 371} ${middle.y - 371} 742 742`} aria-hidden="true"><ChartLayers counts={counts} id="sea"/></svg>
  }>
    <section className="dive-top"><div>
      <h1>Nobody knows until somebody tries.</h1>
      <p>{products.length} things built on CKB. Try one in a few guided steps, then tell its builder how it went.</p>
      <div className="bar"><Link className="button" href="/trials">Try an app</Link><a className="button secondary" href="#line">See how it works</a></div>
    </div></section>
    <section id="line"><div>
      <h2>A listing can’t tell you if it works.</h2>
      <p>So you try it. Open the real app, follow a few short steps, and note what happened. Each trial says up front if you need a test wallet.</p>
    </div></section>
    <section id="floats"><div>
      <h2>Every float is something built on CKB.</h2>
      <p>We list what we can find. Being listed doesn’t mean it works. That’s what trials are for.</p>
      <div className="bar"><Link className="button secondary" href="/projects">See all {products.length}</Link></div>
    </div></section>
    <section id="trial"><div>
      {featured ? <>
        <h2>Follow {featured.name} down.</h2>
        <p>It takes {steps(shown.length)}.</p>
      </> : <>
        <h2>No trials are open today.</h2>
        <p>Come back soon, or list your own.</p>
      </>}
    </div></section>
    {shown.map((step, index) => <section className="dive-step" key={step.title}><div>
      <b>{index + 1} of {shown.length}</b><h2>{step.title}</h2>
    </div></section>)}
    <section className="dive-bottom"><div>
      <h2>{reported ? 'Somebody reported back.' : 'No one has reported back yet.'}</h2>
      <div className="bar">
        {featured ? <Link className="button" href={`/trials/rooms/${encodeURIComponent(featured.id)}`}>{reported ? 'Try it yourself' : 'Be the first'}</Link>
          : <Link className="button" href="/account">List your app</Link>}
        {reported ? <Link className="button secondary" href="/results">Read the reports</Link>
          : featured && <Link className="button secondary" href="/account">List your app</Link>}
      </div>
      {featured && <p>Built something on CKB? List it, write a few steps, and let strangers try it.</p>}
    </div></section>
  </Dive>;
}
