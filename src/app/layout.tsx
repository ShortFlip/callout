import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { PlayerProvider } from '@/components/game/PlayerProvider';
import { Toaster } from 'sonner';
import './globals.css';

// Both faces are vendored in ./fonts instead of fetched by next/font/google.
// Google Fonts now and then answers with extensionless `/l/font?kit=` URLs that
// Turbopack cannot parse, and that fails the build at random
// (vercel/next.js#99114). Self-hosting keeps every build off the network.
// The files are the latin variable subsets from @fontsource-variable 5.3.0,
// which republishes Google Fonts' own files. Jost's range stops at 700, so `font-black` renders at 700.

// One face for everything (the 2027 look): names, buttons, squares and numbers.
// It reads at a glance at both 15px and 100px, which is what a board on a second
// monitor needs, so headings differ by size and weight, not by typeface.
const jost = localFont({
  src: './fonts/jost-latin-wght-normal.woff2',
  variable: '--font-sans',
  weight: '400 700',
});

// Monospace: claim codes only, where O/0 and I/1 must stay distinct
const jetbrainsMono = localFont({
  src: './fonts/jetbrains-mono-latin-wght-normal.woff2',
  variable: '--font-mono',
  weight: '400 700',
});

export const metadata: Metadata = {
  title: 'Callout',
  description: 'Real-time multiplayer bingo for your friend group.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // Dark mode is the default — apply class here so CSS vars resolve correctly
    <html
      lang="en"
      className={`dark ${jost.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <PlayerProvider>
          {children}
        </PlayerProvider>
        <Toaster theme="dark" position="bottom-right" richColors />
      </body>
    </html>
  );
}
