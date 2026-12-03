'use client';

import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';

import { useI18n } from '@/app/i18n-provider';
import { useThemeMode, type ThemeMode } from '@/app/theme-mode';

export function ThemePreference() {
  const { mode, setMode } = useThemeMode();
  const { t } = useI18n();

  return (
    <SegmentedControl
      label={t('settings.appearance.title')}
      value={mode}
      onChange={(value) => setMode(value as ThemeMode)}
    >
      <SegmentedControlItem value="system" label={t('common.system')} />
      <SegmentedControlItem value="light" label={t('common.light')} />
      <SegmentedControlItem value="dark" label={t('common.dark')} />
    </SegmentedControl>
  );
}
