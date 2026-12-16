import type { Metadata } from 'next';
import { Fraunces, Geist } from 'next/font/google';
import { SiteNav } from './site-nav';
import './globals.css';
import './final-ui.css';
import './shared-width.css';
import './builder-experience.css';

const display = Fraunces({ subsets: ['latin'], variable: '--final-display', display: 'swap' });
const ui = Geist({ subsets: ['latin'], variable: '--final-ui', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL('https://trycove.netlify.app'),
  title: {
    default: 'Trycove — CKB products, connections and guided trials',
    template: '%s | Trycove',
  },
  description: 'Explore CKB products, discover possible collaborators, and take part in guided application tests.',
  openGraph: {
    type: 'website',
    siteName: 'Trycove',
    title: 'Trycove — CKB products, connections and guided trials',
    description: 'Explore CKB products, discover possible collaborators, and take part in guided application tests.',
    images: [{
      url: '/opengraph-image',
      width: 1200,
      height: 630,
      alt: 'Trycove — CKB products, connections and guided trials',
    }],
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${ui.variable}`}>
      <body>
        <a href="#main-content" className="skip-to-content">Skip to content</a>
        <header>
          <SiteNav />
        </header>
        <main id="main-content" tabIndex={-1} className="shell">{children}</main>
        <footer className="shell site-footer">
          <strong>trycove<span>●</span></strong>
          <p>Find CKB products, explore possible connections, and try real applications.</p>
        </footer>
      </body>
    </html>
  );
}
