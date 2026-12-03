'use client';

import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { Theme } from '@astryxdesign/core/theme';
import { LinkProvider } from '@astryxdesign/core/Link';
import { QueryClientProvider } from '@tanstack/react-query';
import NextLink from 'next/link';
import { useState, type ReactNode } from 'react';

import zhCN from '@astryxdesign/core/locales/zh-CN.json';

import { defaultThemeSlug, themes } from '@/astryx-themes';
import { createQueryClient } from '@/lib/query/client';

import { TranslationProvider, useI18n } from './i18n-provider';
import { ThemeModeProvider, useThemeMode, type ThemeMode } from './theme-mode';

function ThemedProviders({ children }: { children: ReactNode }) {
  const { mode } = useThemeMode();
  const { locale } = useI18n();
  const [queryClient] = useState(createQueryClient);

  return (
    <InternationalizationProvider
      locale={locale}
      messages={locale === 'zh-CN' ? { 'zh-CN': zhCN } : undefined}
    >
      <Theme theme={themes[defaultThemeSlug]} mode={mode}>
        <LinkProvider component={NextLink}>
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </LinkProvider>
      </Theme>
    </InternationalizationProvider>
  );
}

export function Providers({
  initialMode,
  initialLocale,
  children,
}: {
  initialMode: ThemeMode;
  initialLocale: 'en' | 'zh-CN';
  children: ReactNode;
}) {
  return (
    <TranslationProvider initialLocale={initialLocale}>
      <ThemeModeProvider initialMode={initialMode}>
        <ThemedProviders>{children}</ThemedProviders>
      </ThemeModeProvider>
    </TranslationProvider>
  );
}
