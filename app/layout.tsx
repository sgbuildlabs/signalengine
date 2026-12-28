import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import '@fontsource-variable/hanken-grotesk';
import './styles.css';

export const metadata: Metadata = {
  title: 'Signal Engine',
  description: 'Type a name. Get one page on what changed, what it means and what to ask, with a link to every source.',
  // While it is being tried out. A blocked page could still be listed, so robots.txt does not mention it.
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#0f1517' }], width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>
    {children}
    {/* The three notices are the wording each service requires to be shown in the app. */}
    <footer className="legal">
      <Link className="no-print" href="/terms">Terms and privacy</Link>
      <p>This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</p>
      <p>This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.</p>
      <p>BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.</p>
    </footer>
  </body></html>;
}
