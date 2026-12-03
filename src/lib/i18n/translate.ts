import type { Locale } from './config';
import { en, type MessageKey } from './messages/en';
import { zhCN } from './messages/zh-CN';

export type TranslationValues = Record<string, string | number>;

export function translate(locale: Locale, key: MessageKey, values?: TranslationValues): string {
  const catalog = locale === 'zh-CN' ? zhCN : en;
  const template = catalog[key] ?? en[key] ?? key;
  return template.replaceAll(/\{(\w+)\}/g, (match, name: string) => {
    const value = values?.[name];
    return value === undefined ? match : String(value);
  });
}

export type { MessageKey };
