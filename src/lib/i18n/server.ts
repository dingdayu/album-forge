import 'server-only';

import { cache } from 'react';
import { cookies, headers } from 'next/headers';

import { LOCALE_COOKIE, resolveLocale, type Locale } from '@/lib/i18n/config';
import { translate, type MessageKey, type TranslationValues } from '@/lib/i18n/translate';

export const getLocale = cache(async (): Promise<Locale> => {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  return resolveLocale(cookieStore.get(LOCALE_COOKIE)?.value, headerStore.get('accept-language'));
});

export interface ServerI18n {
  locale: Locale;
  t: (key: MessageKey, values?: TranslationValues) => string;
}

export const getServerI18n = cache(async (): Promise<ServerI18n> => {
  const locale = await getLocale();
  return {
    locale,
    t: (key, values) => translate(locale, key, values),
  };
});
