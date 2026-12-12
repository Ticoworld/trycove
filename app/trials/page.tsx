import React from 'react';
import Link from 'next/link';
import {listPublishedTrials} from '../../lib/trials/trial-packs';
import {BuilderDeclarations} from '../components/builder-declarations';
import {trialLogos} from './trial-media';
import {TrialMark} from './trial-visual';
import {publicPageMetadata} from '../metadata';
import './catalog.css';

export const dynamic='force-dynamic';
export const metadata=publicPageMetadata(
 'Guided application trials',
 'Choose a published CKB trial, check its requirements, and share what you notice while exploring the application.',
);

export default async function TrialsPage() {
  const rooms=await listPublishedTrials();
  const logos=await trialLogos(rooms.map(room=>room.product.id));
  return <div className="trial-catalog tc">
    <header className="tc-head"><h1>Apps you can test</h1><p>Pick a trial, follow the steps in the app, and tell the builders what you noticed.</p></header>
    {rooms.length?<ul className="tc-list">{rooms.map(room=>{
      const bring=room.prerequisites?.length??0;
      return <li key={room.id}><Link className="tc-row" href={`/trials/rooms/${encodeURIComponent(room.id)}`}>
        <TrialMark name={room.product.name} logo={logos.get(room.product.id)}/>
        <span className="tc-text"><strong>{room.product.name}</strong><span>{room.description}</span>
          <small>{room.tasks.length} {room.tasks.length===1?'step':'steps'} · {room.application.network}{bring?` · ${bring} to have ready`:''}</small></span>
        <span className="tc-go">View trial <i aria-hidden="true">→</i></span>
      </Link></li>;})}</ul>
    :<div className="tc-empty"><svg viewBox="0 0 160 110" aria-hidden="true" fill="none" stroke="#29263b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M14 92h132"/><rect x="34" y="30" width="92" height="62" rx="6" fill="#fffaf0"/><path d="M34 46h92M56 30V18h48v12"/><circle cx="80" cy="70" r="9" fill="#f8cb61"/></svg>
      <h2>No trials are open right now</h2><p>New ones appear here when builders publish them. Meanwhile, look at what’s being built.</p><Link className="tc-button" href="/projects">Explore projects</Link></div>}
    <BuilderDeclarations testingOnly/>
    <p className="tc-foot">Looking for controlled test records? <Link href="/results?view=technical">See technical results</Link></p>
  </div>;
}
