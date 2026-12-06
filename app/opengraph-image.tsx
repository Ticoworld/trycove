import { ImageResponse } from 'next/og';

export const alt = 'Trycove — CKB products, connections and guided trials';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
          padding: '58px 68px',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#f8f4e9',
          color: '#29263b',
          fontFamily: 'Arial, sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 30, fontWeight: 800, letterSpacing: -2 }}>
          trycove <span style={{ color: '#fb907d', fontSize: 18, marginLeft: 5 }}>●</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 50 }}>
          <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 620 }}>
            <div style={{ display: 'flex', flexDirection: 'column', fontSize: 64, lineHeight: 1.05, fontWeight: 700, letterSpacing: -3 }}>
              Find CKB products.
              <br />
              Try them with people.
            </div>
            <div style={{ marginTop: 24, fontSize: 23, color: '#5e5859' }}>
              Products · connections · guided trials
            </div>
          </div>
          <svg width="360" height="300" viewBox="0 0 360 300" fill="none" aria-hidden="true">
            <path d="M32 55Q52 24 104 34L170 47Q192 55 187 103L177 137Q165 160 121 153L59 145Q25 137 22 103Z" fill="#f8cb61" stroke="#29263b" strokeWidth="5" />
            <path d="M211 40Q226 19 269 28L326 39Q349 47 343 87L333 129Q327 150 287 148L229 140Q199 132 198 98Z" fill="#fb907d" stroke="#29263b" strokeWidth="5" />
            <path d="M24 190Q41 169 86 174L159 183Q188 188 183 229L174 263Q166 283 127 278L55 269Q24 264 19 235Z" fill="#b7a8ef" stroke="#29263b" strokeWidth="5" />
            <path d="M209 184Q228 164 268 171L329 181Q353 188 346 228L335 265Q329 285 290 282L228 274Q199 267 197 233Z" fill="#81d4e4" stroke="#29263b" strokeWidth="5" />
            <path d="M180 89C207 110 207 181 179 207" stroke="#29263b" strokeWidth="4" strokeDasharray="5 10" strokeLinecap="round" />
            <circle cx="108" cy="92" r="24" fill="#fffaf0" stroke="#29263b" strokeWidth="4" />
            <path d="m98 91 9-10 12 10-11 10z" fill="#f8cb61" stroke="#29263b" strokeWidth="3" />
            <path d="M232 93h72v48h-72z" fill="#fffaf0" stroke="#29263b" strokeWidth="4" />
            <path d="M245 106h43m-43 12h28" stroke="#29263b" strokeWidth="4" strokeLinecap="round" />
            <path d="M60 222h84m-84 12h58" stroke="#29263b" strokeWidth="5" strokeLinecap="round" />
            <path d="M239 226h69m-69 14h45" stroke="#29263b" strokeWidth="5" strokeLinecap="round" />
          </svg>
        </div>
        <div style={{ width: 160, height: 8, background: '#29263b', boxShadow: '9px 8px 0 #fb907d' }} />
      </div>
    ),
    size,
  );
}
