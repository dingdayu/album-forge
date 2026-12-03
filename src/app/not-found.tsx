import { AppShell } from '@astryxdesign/core/AppShell';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';

import { PageFrame } from '@/components/page-frame';
import { SidebarNav } from '@/components/sidebar-nav';
import { getServerI18n } from '@/lib/i18n/server';

export default async function NotFound() {
  const { t } = await getServerI18n();

  return (
    <AppShell sideNav={<SidebarNav />} height="fill" contentPadding={0} variant="surface">
      <PageFrame>
        <Card variant="muted" padding={8}>
          <EmptyState
            title={t('notFound.title')}
            description={t('notFound.description')}
            headingLevel={1}
            actions={<Button label={t('notFound.back')} href="/" variant="primary" />}
          />
        </Card>
      </PageFrame>
    </AppShell>
  );
}
