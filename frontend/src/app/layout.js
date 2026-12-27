// Self-hosted variable fonts: split by unicode-range, so browsers fetch only the pieces a page uses.
import '@fontsource-variable/oxanium/wght.css';
import '@fontsource-variable/noto-sans-jp/wght.css';
import './fonts.css';
import './globals.css';
import { Providers } from './providers';
import { ColorModeScript } from '@chakra-ui/react';

export const metadata = {
  title: 'Grimoire',
  description: 'Your personal video game backlog manager',
  manifest: '/web/site.webmanifest',
  icons: {
    icon: [
      { url: '/favicon/favicon.ico', sizes: '48x48' },
      { url: '/favicon/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    shortcut: '/favicon/favicon.ico',
    apple: { url: '/web/apple-touch-icon.png', sizes: '180x180' },
  },
};

export const viewport = {
  themeColor: '#0f172a',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head />
      <body>
        <ColorModeScript initialColorMode="system" storageKey="chakra-ui-color-mode" />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
