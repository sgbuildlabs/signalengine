import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource-variable/spline-sans-mono';
import './styles.css';

export const metadata: Metadata = {
  title: 'Signal Engine',
  description: 'Know what is changing around an account before you walk into the room.',
};
export const viewport: Viewport = { themeColor: '#0b3a8a', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
