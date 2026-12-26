import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/hanken-grotesk';
import './styles.css';

export const metadata: Metadata = {
  title: 'Signal Engine',
  description: 'Type a name. Get one page on what changed, what it means and what to ask, with a link to every source.',
};
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#0f1517' }], width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
