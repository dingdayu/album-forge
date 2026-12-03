export const LOCALES = ['en', 'zh-CN'] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'albumforge-locale';

export function isLocale(value: string | undefined | null): value is Locale {
  return value === 'en' || value === 'zh-CN';
}

export function resolveLocale(
  stored: string | undefined | null,
  acceptLanguage: string | null | undefined,
): Locale {
  if (isLocale(stored)) {
    return stored;
  }
  const languages = (acceptLanguage ?? '').toLowerCase();
  if (languages.includes('zh')) {
    return 'zh-CN';
  }
  return DEFAULT_LOCALE;
}
