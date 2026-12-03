'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Breadcrumbs, BreadcrumbItem } from '@astryxdesign/core/Breadcrumbs';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { usePathname } from 'next/navigation';

import { StudioIcon } from '@/components/studio-icon';
import type { MessageKey } from '@/lib/i18n/translate';
import { useI18n } from '@/app/i18n-provider';
import { useThemeMode } from '@/app/theme-mode';

const ROUTE_LABELS: Record<string, MessageKey> = {
  '/': 'nav.dashboard',
  '/library': 'nav.library',
  '/videos': 'nav.videos',
  '/albums': 'nav.albums',
  '/templates': 'nav.templates',
  '/settings': 'nav.settings',
};

function labelKeyFor(pathname: string): MessageKey | null {
  return ROUTE_LABELS[pathname] ?? null;
}

/**
 * Slim, contextual command bar inside the workspace. It keeps global actions
 * (settings, appearance) available without competing with the page content.
 */
export function StudioContextBar() {
  const pathname = usePathname();
  const { mode, resolvedMode, setMode } = useThemeMode();
  const { locale, setLocale, t } = useI18n();
  const isDark = resolvedMode === 'dark';
  const labelKey = labelKeyFor(pathname);

  return (
    <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
      <Breadcrumbs variant="supporting" label={t('shell.breadcrumb')}>
        <BreadcrumbItem href="/">{t('common.studio')}</BreadcrumbItem>
        <BreadcrumbItem isCurrent>
          {labelKey
            ? t(labelKey)
            : (pathname.split('/').filter(Boolean).at(-1) ?? t('common.studio'))}
        </BreadcrumbItem>
      </Breadcrumbs>
      <HStack gap={1} vAlign="center" wrap="wrap">
        <Badge
          variant="neutral"
          label={
            mode === 'system'
              ? t('shell.autoTheme')
              : mode === 'dark'
                ? t('common.dark')
                : t('common.light')
          }
        />
        <Button
          label={t('common.settings')}
          href="/settings"
          variant="ghost"
          size="sm"
          isIconOnly
          tooltip={t('common.settings')}
          icon={<StudioIcon name="settings" />}
        />
        <Button
          label={locale === 'en' ? '中文' : 'EN'}
          variant="ghost"
          size="sm"
          icon={<StudioIcon name="languages" />}
          tooltip={t('shell.switchLanguage')}
          onClick={() => setLocale(locale === 'en' ? 'zh-CN' : 'en')}
        />
        <Button
          label={isDark ? t('shell.switchToLight') : t('shell.switchToDark')}
          variant="ghost"
          size="sm"
          isIconOnly
          tooltip={isDark ? t('shell.switchToLight') : t('shell.switchToDark')}
          icon={<StudioIcon name={isDark ? 'sun' : 'moon'} />}
          onClick={() => setMode(isDark ? 'light' : 'dark')}
        />
      </HStack>
    </HStack>
  );
}
