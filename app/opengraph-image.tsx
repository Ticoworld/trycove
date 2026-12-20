import {ImageResponse} from 'next/og';
import {TONES} from '../lib/chart/cove';
import {sheetOutlines} from '../lib/chart/sheet';

export const alt = 'Trycove — CKB products, connections and guided trials';
export const size = {width: 1200, height: 630};
export const contentType = 'image/png';

/** A typical spread of products, only so the picture has a shape. No numbers from it are shown. */
const SHAPE = {'developer-tools': 20, 'payments-checkout': 10, 'accounts-identity': 12, 'digital-assets': 7, 'trading-markets': 7, 'funding-community': 4, 'chain-data-indexing': 5};

export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{display: 'flex', width: '100%', height: '100%', background: TONES[0], color: '#fff'}}>
      <svg width="1200" height="630" viewBox="-440 90 1100 577" style={{position: 'absolute', left: 0, top: 0}}>
        {sheetOutlines(SHAPE).map((outline, index) => outline
          ? <path key={index} d={outline} fillRule="evenodd" fill={TONES[index + 1]} stroke="#fff" strokeOpacity={index ? 0.25 : 1} strokeWidth={index ? 0.8 : 3}/> : null)}
        <g transform="translate(-262 0)"><path d="M800 0V430" stroke="#ff6b2c" strokeWidth="5"/>
        <path d="M791 420h18l19 118-8 14h-40l-8-14z" fill="#ff6b2c"/>
        <path d="M781 488h38l3 19h-44z" fill="#fff"/>
        <path d="M803 200h66l-16 18 16 18h-66zM803 320h66l-16 18 16 18h-66z" fill="#fff"/></g>
      </svg>
      <div style={{display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '54px 64px', width: 820}}>
        <div style={{display: 'flex', alignItems: 'center', fontSize: 40, letterSpacing: -2}}>trycove<div style={{width: 14, height: 14, marginLeft: 6, marginTop: 14, borderRadius: 7, background: '#ff6b2c'}}/></div>
        <div style={{display: 'flex', flexDirection: 'column', fontSize: 88, lineHeight: 1.02, letterSpacing: -4}}><span>Nobody knows</span><span>until somebody</span><span>tries.</span></div>
        <div style={{display: 'flex', fontSize: 30, color: '#dfe6ea'}}>Find what’s built on CKB, and try it.</div>
      </div>
    </div>,
    size,
  );
}
