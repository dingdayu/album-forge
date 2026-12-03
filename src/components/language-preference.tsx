'use client';

import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';

import { useI18n } from '@/app/i18n-provider';
import type { Locale } from '@/lib/i18n/config';

export function LanguagePreference() {
  const { locale, setLocale, t } = useI18n();

  return (
    <SegmentedControl
      label={t('settings.language.title')}
      value={locale}
      onChange={(value) => setLocale(value as Locale)}
    >
      <SegmentedControlItem value="en" label={t('common.english')} />
      <SegmentedControlItem value="zh-CN" label={t('common.chinese')} />
    </SegmentedControl>
  );
}
