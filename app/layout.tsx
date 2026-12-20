import type { Metadata, Viewport } from 'next';
import { Instrument_Sans, Libre_Caslon_Display, Libre_Caslon_Text } from 'next/font/google';
import { SiteFooter } from './components/site-footer';
import { SiteNav } from './site-nav';
import './globals.css';
import './workspace.css';
import { CkbConnectorProvider } from './ccc-provider';

const display = Libre_Caslon_Display({ subsets: ['latin'], weight: '400', variable: '--font-display', display: 'swap' });
const chart = Libre_Caslon_Text({ subsets: ['latin'], weight: '400', style: 'italic', variable: '--font-chart', display: 'swap' });
const ui = Instrument_Sans({ subsets: ['latin'], variable: '--font-ui', display: 'swap' });

export const viewport: Viewport = { themeColor: '#304452', colorScheme: 'dark' };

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
    <html lang="en" className={`${display.variable} ${chart.variable} ${ui.variable}`}>
      <body>
        <a href="#main-content" className="skip-to-content">Skip to content</a>
        <header>
          <SiteNav />
        </header>
        <CkbConnectorProvider>
          <main id="main-content" tabIndex={-1}>{children}</main>
        </CkbConnectorProvider>
        <SiteFooter />
      </body>
    </html>
  );
}
