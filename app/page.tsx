import Link from 'next/link';
import {Fraunces, Geist} from 'next/font/google';
import {listPublishedTrials} from '../lib/trials/trial-packs';
import './home.css';
import {HomeMotion} from './home-motion';
import {BuilderArtwork as BuilderComic, FeedbackArtwork, TestingSequenceArtwork} from './home-comics';
import {SiteHeader} from './components/site-header';
import {publicPageMetadata} from './metadata';

const display = Fraunces({subsets:['latin'], style:['normal','italic'], variable:'--home-display', display:'swap'});
const interfaceFont = Geist({subsets:['latin'], variable:'--home-ui', display:'swap'});
export const dynamic = 'force-dynamic';
export const metadata = publicPageMetadata(
  'Discover, connect and test CKB projects',
  'Find useful apps, explore collaborations and try guided application tests across CKB.',
);



function World(){return <div className="world"><svg viewBox="0 0 900 720" role="group" aria-label="Explore by area" xmlns="http://www.w3.org/2000/svg">
 <defs><pattern id="world-dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.5" fill="#29263b" opacity=".13"/></pattern></defs><rect width="900" height="720" fill="#dfeae9"/><path d="M390 255C450 220 480 275 510 315S545 375 500 421M320 335q-10 36 34 57" fill="none" stroke="#29263b" strokeWidth="5" strokeDasharray="3 15" strokeLinecap="round"/>
 <Link href="/map?region=payments-checkout" className="world-region region-payments" aria-label="Explore payments"><path className="focus-halo" aria-hidden="true" d="M80 100Q129 45 222 63L388 80Q427 97 421 164L402 286Q383 342 291 328L143 331Q68 318 55 244Z"/><path className="region-shape" fill="#f8cb61" d="M80 100Q129 45 222 63L388 80Q427 97 421 164L402 286Q383 342 291 328L143 331Q68 318 55 244Z"/><g className="region-object"><g transform="translate(140 110) rotate(-7 65 65)"><ellipse cx="65" cy="57" rx="66" ry="41" fill="#fff5d7"/><path d="M0 57v28c4 23 30 42 66 42s62-20 65-42V57" fill="#e4ad46"/><path d="M39 57l34-17 23 19-35 18z" fill="#f8c957"/></g></g><g className="world-label" transform="translate(95 250)"><rect width="205" height="60"/><text x="16" y="41">Payments</text></g></Link>
 <Link href="/map?region=trading-markets" className="world-region region-trade" aria-label="Explore trade and swap"><path className="region-shape" fill="#fb907d" d="M472 105Q496 63 565 65L780 60Q854 65 853 147L832 272Q825 329 749 339L582 317Q485 335 466 281L443 174Q435 138 472 105Z"/><g className="region-object"><g transform="translate(560 120)"><path d="M15 142V75l60-33 78 31v69L78 177Z" fill="#fff3ea"/><path d="M78 177v-70l75-34M15 75l63 32L153 73" fill="none"/><path d="M45 76l17-8 27 11 30-22" fill="none"/></g></g><g className="world-label" transform="translate(600 245)"><rect width="250" height="60"/><text x="16" y="41">Trade &amp; swap</text></g></Link>
 <Link href="/projects?category=Fiber" className="world-region region-fiber" aria-label="Explore Fiber products"><path className="region-shape" fill="#b7a8ef" d="M60 405Q92 372 166 374L378 398Q429 412 430 480L416 622Q415 674 355 676L123 654Q54 652 55 588L41 480Q40 429 60 405Z"/><g className="region-object"><g transform="translate(140 445)"><path d="M0 67C50 13 72 134 135 57S218 65 245 31" fill="none" strokeWidth="7"/><circle className="fiber-node fiber-one" cx="0" cy="67" r="20" fill="#fff8e8"/><circle className="fiber-node fiber-two" cx="135" cy="57" r="20" fill="#f8c957"/><circle className="fiber-node fiber-three" cx="245" cy="31" r="20" fill="#ff8e7a"/><path d="M0 47V4m135 33v-48m110 20v-44" fill="none"/></g></g><g className="world-label" transform="translate(95 585)"><rect width="130" height="60"/><text x="16" y="41">Fiber</text></g></Link>
 <Link href="/map?region=developer-tools" className="world-region region-build" aria-label="Explore developer and contract tools"><path className="region-shape" fill="#81d4e4" d="M500 404Q536 369 590 380L784 371Q851 371 852 450L866 594Q854 663 785 664L522 678Q468 660 465 597L466 475Q469 433 500 404Z"/><g className="region-object"><g transform="translate(559 430)"><path d="M10 72L105 30L205 72V167L105 209L10 167Z" fill="#f8f4e8"/><path className="box-lid" d="M10 72l95 47 100-47" fill="none"/><path d="M105 119v90M34 116l23-13 22 12m97 0-23-12-22 12m3-22-21 44" fill="none"/></g></g><g className="world-label" transform="translate(600 580)"><rect width="205" height="60"/><text x="16" y="41">Build apps</text></g></Link>
 </svg></div>}

function CategoryIndex(){
 const entries=[['Payments','/map?region=payments-checkout'],['Trade & swap','/map?region=trading-markets'],['Fiber','/projects?category=Fiber'],['Build apps','/map?region=developer-tools'],['Wallets','/map?region=accounts-identity'],['Chain data','/map?region=chain-data-indexing']];
 return <nav className="category-index home-inner" aria-label="Browse by purpose">
  <div className="category-intro"><span className="category-heading">Browse by purpose</span><small className="category-note">Payments and Fiber share one map area. Fiber opens the catalog.</small></div>
  <div className="category-links">{entries.map(([label,href],index)=><Link href={href} key={label} aria-label={label==='Fiber'?'Browse Fiber products in the catalog':label==='Payments'?'Payments in the Payments and Fiber group':undefined}><i className={`category-mark mark-${index}`} aria-hidden="true"/>{label}</Link>)}</div>
 </nav>
}

function Comic(){return <div className="comic" role="img" aria-label="Conceptual illustration: a maker assembles a turquoise payment component. Another builder has a gap in a checkout and receives the component. The second builder tries it, then sends a note about friction back to the maker. This is an imagined example, not a recorded test.">
 <svg className="comic-maker" viewBox="0 0 370 360" aria-hidden="true"><defs><pattern id="dots" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#29263b" opacity=".18"/></pattern></defs><path fill="#f8cb61" stroke="#29263b" strokeWidth="4" d="M3 28Q3 3 28 3h339v354H3z"/><path fill="url(#dots)" d="M5 5h360v350H5z"/><path d="M0 276l367-43v124H0" fill="#f2ad65" stroke="#29263b" strokeWidth="4"/><g stroke="#29263b" strokeWidth="4" strokeLinejoin="round"><g className="comic-maker-tool"><path d="M91 137l132-32 54 40-130 34z" fill="#fff8e8"/><path d="M111 149l118-28 37 27-119 29z" fill="#81d4e4"/><path d="M188 133l23-6 14 10-23 6z" fill="#fb907d"/></g><path d="M37 270q30-53 59-65l34-20q13-7 20 3 6 10-6 18l-13 10 49-6q16-1 17 10 0 9-13 13l-61 15-33 36z" fill="#e9ae94"/><path d="M318 281q-24-50-47-68l-27-18q-12-8-20 1-7 9 4 19l10 10-40-6q-15-1-17 10-1 10 12 14l55 16 20 32z" fill="#e9ae94"/><path d="M25 303l52-15m202 17 44-15" fill="none"/></g><text x="32" y="48" className="comic-label">Payment tool</text></svg>
 <svg className="comic-connection" viewBox="0 0 550 360" aria-hidden="true"><path fill="#fb907d" stroke="#29263b" strokeWidth="4" d="M3 3h544v354H3z"/><path d="M100 47h390v259H100z" fill="#fff8e8" stroke="#29263b" strokeWidth="5"/><path d="M100 82h390M125 65h7m17 0h7m17 0h7" fill="none" stroke="#29263b" strokeWidth="4"/><path d="M128 112h137v18H128zm0 35h115v12H128z" fill="#e9ddd1"/><path d="M290 107h169v152H290z" fill="#f9f1df" stroke="#29263b" strokeWidth="3"/><text x="306" y="142" className="comic-label">Needs checkout</text><path className="comic-slot" d="M311 177h126v54H311z" fill="#fff8e8" stroke="#29263b" strokeWidth="4" strokeDasharray="7 7"/><path d="M131 199q31-36 64-39l48 17q13 5 10 17t-16 9l-21-4 24 20q11 11 2 19t-19 0l-39-25-28 20z" fill="#bb806d" stroke="#29263b" strokeWidth="4"/><g className="comic-offer"><path d="M233 188l67-17 36 24-68 19z" fill="#81d4e4" stroke="#29263b" strokeWidth="4"/><path d="M278 183l13-3 10 7-13 3z" fill="#fb907d" stroke="#29263b" strokeWidth="3"/></g><path d="M336 202q34-4 47-3" fill="none" stroke="#29263b" strokeWidth="4" strokeDasharray="5 8"/><path d="M21 287q23-54 62-60l32 12-9 49-42 14z" fill="#4a6395"/><path d="M46 291q-4-24 14-39 17-14 35-2l5 34-15 22z" fill="#e9ae94" stroke="#29263b" strokeWidth="4"/></svg>
 <svg className="comic-attempt" viewBox="0 0 350 360" aria-hidden="true"><path fill="#b7a8ef" stroke="#29263b" strokeWidth="4" d="M3 3h319q25 0 25 25v329H3z"/><path d="M35 39h259v155H35z" fill="#fff8e8" stroke="#29263b" strokeWidth="4"/><path d="M55 61h104v11H55zm0 23h78v9H55z" fill="#d9d2c6"/><path d="M166 91h104v54H166z" fill="#81d4e4" stroke="#29263b" strokeWidth="4"/><path d="M236 101h19v12h-19z" fill="#fb907d" stroke="#29263b" strokeWidth="3"/><path d="M117 173q7-32 18-38 9-4 13 5l3 16q6-21 17-17 6 3 2 16l-3 14q11-16 20-9 5 5-2 14l-25 29-37-3z" fill="#e9ae94" stroke="#29263b" strokeWidth="4"/><g className="comic-feedback"><g transform="rotate(5 245 260)"><path d="M154 210h169v118H154z" fill="#fff8e8" stroke="#29263b" strokeWidth="4"/><text x="170" y="242" className="comic-label note-label">Payment</text><text x="170" y="266" className="comic-label note-label">got stuck</text><circle cx="284" cy="278" r="15" fill="none" stroke="#e96d5a" strokeWidth="4"/><path d="M282 270v10m0 7v1" stroke="#e96d5a" strokeWidth="4"/></g></g><g className="comic-return"><path d="M28 283q42-15 92-3" fill="none" stroke="#29263b" strokeWidth="4" strokeDasharray="4 9"/><path d="M29 273l-10 11 14 9" fill="none" stroke="#29263b" strokeWidth="4"/></g></svg>
 </div>}

function Invitation(){return <section className="invitation"><div className="invitation-inner home-inner"><div className="invitation-copy"><h2>Feedback that helps builders</h2><p>Trial notes stay private unless someone chooses to include them in a report. Builders can review shared feedback and record follow-up.</p><Link href="/results">View testing reports</Link></div><FeedbackArtwork/></div></section>}
export default async function Home(){
 const rooms=await listPublishedTrials();
 return <div className={"home " + display.variable + " " + interfaceFont.variable}><HomeMotion/><SiteHeader/>
  <section className="home-hero home-inner">
   <div className="home-copy">
    <h1>Discover,<br/>connect and test<br/><em>CKB projects</em></h1>
    <p className="home-lead">Find useful apps, explore collaborations and try guided application tests across CKB.</p>
    <div className="home-actions"><Link className="home-primary" href="/projects">Explore projects</Link><Link className="home-secondary" href="/trials">Test an app</Link></div>
    <nav className="home-quick-links" aria-label="More ways to explore"><Link href="/opportunities">Find collaborators</Link><Link href="/account">Get your app tested</Link></nav>
   </div>
   <World/>
  </section>
  <CategoryIndex/>
  <section className="home-story" aria-label="Illustrative example of two projects that could work together">
   <div className="home-inner story-inner"><h2>Find projects to work with</h2><Comic/><p className="story-disclaimer">Illustrative example. No integration or test is shown.</p><Link className="story-link section-action" href="/opportunities">Explore connections</Link></div>
  </section>
  <section className="home-discover">
   <div className="home-inner discover-inner">
    <h2>How testing works</h2>
    <ol className="trial-steps">
     <li><span className="step-art"><TestingSequenceArtwork step={1}/></span><span className="step-number">1</span><div><strong>Choose an app</strong><p>Check its network and requirements.</p></div></li>
     <li><span className="step-art"><TestingSequenceArtwork step={2}/></span><span className="step-number">2</span><div><strong>Follow the tasks</strong><p>Use the app as you go.</p></div></li>
     <li><span className="step-art"><TestingSequenceArtwork step={3}/></span><span className="step-number">3</span><div><strong>Record what happened</strong><p>Choose any feedback you want to share.</p></div></li>
    </ol>
    <div className="discover-title"><h3>Apps you can test</h3><Link className="section-action" href="/trials">View all trials</Link></div>
    {rooms.length?<div className="room-list">{rooms.slice(0,3).map(room=><div className="ticket-wrap" key={room.id}><Link className="ticket" href={"/trials/rooms/" + encodeURIComponent(room.id)}><div className="ticket-body"><h4>{room.product.name}</h4><p>{room.description}</p><small>{room.application.network} · {room.tasks.length} {room.tasks.length===1?'task':'tasks'}</small><span className="ticket-action">View trial</span></div></Link></div>)}</div>:<div className="home-empty"><p>No trials are open right now.</p><Link className="section-action" href="/projects">Browse projects</Link></div>}
   </div>
  </section>
  <section className="builder-invitation"><div className="home-inner builder-inner"><BuilderComic/><div className="builder-copy"><h2>Get your app tested</h2><p>Prepare guided tasks and share a trial. People choose whether to take part and what feedback to send.</p><Link href="/account">Create a trial</Link></div></div></section>
  <Invitation/>
  <footer className="home-footer"><div className="home-footer-inner home-inner"><Link className="home-brand" href="/">trycove<span>●</span></Link><nav aria-label="Footer"><Link href="/projects">Projects</Link><Link href="/opportunities">Connections</Link><Link href="/trials">Guided trials</Link><Link href="/about">About</Link></nav></div></footer>
 </div>
}
