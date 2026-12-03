import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';

import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './fonts.css';

import { APP_NAME } from '@/lib/app-meta';
import { getLocale, getServerI18n } from '@/lib/i18n/server';

import { Providers } from './providers';
import type { ThemeMode } from './theme-mode';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: {
      default: APP_NAME,
      template: `%s · ${APP_NAME}`,
    },
    description: t('app.description'),
    applicationName: APP_NAME,
    icons: [{ rel: 'icon', url: '/favicon.svg', type: 'image/svg+xml' }],
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f4efe6' },
    { media: '(prefers-color-scheme: dark)', color: '#141010' },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [storedCookie, locale] = await Promise.all([
    cookies().then((store) => store.get('albumforge-theme')?.value),
    getLocale(),
  ]);
  const stored = storedCookie;
  const initialMode: ThemeMode =
    stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';

  return (
    <html lang={locale}>
      <body>
        <Providers initialMode={initialMode} initialLocale={locale}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
