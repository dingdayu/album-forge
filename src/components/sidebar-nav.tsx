'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Icon } from '@astryxdesign/core/Icon';
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { BookImage, Images, LayoutDashboard, LayoutTemplate, Settings2 } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { StudioIcon } from '@/components/studio-icon';
import { useSystemStatus } from '@/features/system/hooks';
import { APP_VERSION } from '@/lib/app-meta';
import { useI18n } from '@/app/i18n-provider';

function isActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav() {
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { t } = useI18n();
  const { readiness, isChecking, isOffline } = useSystemStatus();
  const status = isOffline
    ? { label: t('shell.apiOffline'), variant: 'error' as const }
    : readiness.data?.status === 'degraded'
      ? { label: t('shell.degraded'), variant: 'warning' as const }
      : readiness.data?.status === 'ready'
        ? { label: t('shell.operational'), variant: 'success' as const }
        : readiness.isError
          ? { label: t('shell.readinessUnavailable'), variant: 'warning' as const }
          : isChecking
            ? { label: t('shell.checking'), variant: 'neutral' as const }
            : { label: t('shell.unknown'), variant: 'neutral' as const };

  const workspaceItems = [
    { href: '/', label: t('nav.dashboard'), icon: <Icon icon={LayoutDashboard} /> },
    { href: '/library', label: t('nav.library'), icon: <Icon icon={Images} /> },
    { href: '/videos', label: t('nav.videos'), icon: <StudioIcon name="video" /> },
    { href: '/albums', label: t('nav.albums'), icon: <Icon icon={BookImage} /> },
  ];
  const studioItems = [
    { href: '/templates', label: t('nav.templates'), icon: <Icon icon={LayoutTemplate} /> },
  ];
  const systemItems = [
    { href: '/settings', label: t('nav.settings'), icon: <Icon icon={Settings2} /> },
  ];

  return (
    <SideNav
      aria-label={t('nav.label')}
      collapsible={{
        isCollapsed,
        onCollapsedChange: setIsCollapsed,
        hasButton: true,
      }}
      header={
        <SideNavHeading
          heading="AlbumForge"
          superheading={t('common.studio')}
          icon={<StudioIcon name="images" size="lg" color="accent" />}
          headingHref="/"
        />
      }
      footer={
        isCollapsed ? undefined : (
          <VStack gap={1} paddingInline={2} paddingBlock={1}>
            <Badge variant={status.variant} label={status.label} />
            <Text type="supporting" color="secondary">
              v{APP_VERSION} · {t('shell.phase')}
            </Text>
          </VStack>
        )
      }
    >
      <SideNavSection title={t('nav.workspace')}>
        {workspaceItems.map((item) => (
          <SideNavItem
            key={item.href}
            label={item.label}
            href={item.href}
            icon={item.icon}
            isSelected={isActive(pathname, item.href)}
          />
        ))}
      </SideNavSection>
      <SideNavSection title={t('nav.studio')}>
        {studioItems.map((item) => (
          <SideNavItem
            key={item.href}
            label={item.label}
            href={item.href}
            icon={item.icon}
            isSelected={isActive(pathname, item.href)}
          />
        ))}
      </SideNavSection>
      <SideNavSection title={t('nav.system')}>
        {systemItems.map((item) => (
          <SideNavItem
            key={item.href}
            label={item.label}
            href={item.href}
            icon={item.icon}
            isSelected={isActive(pathname, item.href)}
          />
        ))}
      </SideNavSection>
    </SideNav>
  );
}
