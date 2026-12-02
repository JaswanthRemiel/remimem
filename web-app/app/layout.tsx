import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { RootProvider } from 'fumadocs-ui/provider/next';
import './global.css';
import type { Metadata } from 'next';
import { Geist_Pixel, Inter, JetBrains_Mono } from 'next/font/google';
import { appDescription, appName, siteUrl } from '@/lib/shared';

const inter = Inter({
  subsets: ['latin'],
});
// Bitmap headings, set against halftone imagery.
const pixel = Geist_Pixel({
  subsets: ['latin'],
  variable: '--font-pixel',
  // Next has no fallback metrics for this face; without this it warns on every build.
  adjustFontFallback: false,
});
const jetbrains = JetBrains_Mono({
  // Greek for the ΜΝΗΜΟΣΥΝΗ label on the landing page.
  subsets: ['latin', 'greek'],
  variable: '--font-jetbrains',
});

export const metadata: Metadata = {
  // Preview images need absolute URLs on the public domain, or chat apps show no picture.
  metadataBase: new URL(siteUrl),
  openGraph: {
    type: 'website',
    siteName: appName,
    url: '/',
    locale: 'en_US',
  },
  twitter: { card: 'summary_large_image' },
  title: { default: `${appName}: codebase memory for coding agents`, template: `%s | ${appName}` },
  description: appDescription,
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${inter.className} ${pixel.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <body className="flex flex-col min-h-screen">
        {/* Dark only: there is no light mode. */}
        <RootProvider theme={{ forcedTheme: 'dark', defaultTheme: 'dark', enableSystem: false }}>
          {children}
        </RootProvider>
        {/* Visitor counts and Core Web Vitals on Vercel; both are cookieless. */}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
