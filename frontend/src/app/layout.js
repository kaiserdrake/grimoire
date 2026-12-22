import './globals.css';
import { Fraunces, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import { Providers } from './providers';
import { ColorModeScript } from '@chakra-ui/react';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-fraunces',
  display: 'swap',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata = {
  title: 'Grimoire',
  description: 'Your personal video game backlog manager',
  icons: {
    icon: '/grimoire-64.png',
    shortcut: '/grimoire-64.png',
    apple: '/grimoire-180.png',
  },
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <head />
      <body>
        <ColorModeScript initialColorMode="system" storageKey="chakra-ui-color-mode" />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
