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
  'Trycove: try apps built on CKB',
  'See what people have built on CKB, try apps that are open for testing, and tell the builders what happened.',
);

const steps = (count: number) => `${count} ${count === 1 ? 'step' : 'steps'}`;

/** Every trial goes the same way, so the line shows that, not one chosen app. */
const HOW = ['Pick an app that’s open to try.', 'Follow its few steps in the real app.', 'Say what worked and what didn’t.'];

/** The products somebody has agreed to show a report about in public. */
const productsWithReports = publicData('products-with-reports', async () => {
  const rows = await db.selectDistinct({id: handoffReports.projectId}).from(handoffReports)
    .innerJoin(feedbackListingConsents, eq(handoffReports.id, feedbackListingConsents.reportId))
    .where(isNull(handoffReports.revokedAt));
  return new Set(rows.map(row => row.id));
});

export default async function Home() {
  const [{counts, products, trials}, withReports] = await Promise.all([getCoveData(), productsWithReports()]);
  const reported = withReports.size > 0;
  const shown = trials.length ? HOW : [];
  const areas = COVE_AREAS.map(area => ({
    ...area, count: counts[area.slug] ?? 0,
    products: products.filter(product => product.area === area.slug).map(({id, name}) => ({id, name})),
  }));
  // One light per product, even when it has two trials open, and few enough to read.
  const open: CoveTrial[] = trials.filter(trial => trial.open);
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
      {trials.length ? <>
        <h2>Every trial goes the same way.</h2>
        <p>{open.length ? `${open.length} ${open.length === 1 ? 'trial is' : 'trials are'} open right now. No account needed.` : 'Every trial needs an account right now.'}</p>
      </> : <>
        <h2>No trials are open today.</h2>
        <p>Come back soon, or list your own.</p>
      </>}
    </div></section>
    {shown.map((step, index) => <section className="dive-step" key={step}><div>
      <b>{index + 1} of {shown.length}</b><h2>{step}</h2>
    </div></section>)}
    <section className="dive-bottom"><div>
      <h2>{reported ? 'People are reporting back.' : 'No one has reported back yet.'}</h2>
      <div className="bar">
        <Link className="button" href={trials.length ? '/trials' : '/projects'}>{trials.length ? 'Try an app' : 'See what’s listed'}</Link>
        {reported && <Link className="button secondary" href="/results">Read the reports</Link>}
      </div>
      <div className="dive-builders">
        <p>Built something on CKB? Let strangers try it.</p>
        <Link className="button secondary" href="/account">List your app</Link>
      </div>
    </div></section>
  </Dive>;
}
