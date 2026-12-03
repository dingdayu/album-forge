import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { Metadata } from 'next';

import { PageFrame } from '@/components/page-frame';
import { PageHeader } from '@/components/page-header';
import { PhasePlaceholder } from '@/components/phase-placeholder';
import { StudioIcon } from '@/components/studio-icon';
import { getServerI18n } from '@/lib/i18n/server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t('nav.templates') };
}

export default async function TemplatesPage() {
  const { t } = await getServerI18n();
  const families = [
    t('templates.family.1'),
    t('templates.family.2'),
    t('templates.family.3'),
    t('templates.family.4'),
    t('templates.family.5'),
    t('templates.family.6'),
    t('templates.family.7'),
    t('templates.family.8'),
  ];
  const capabilities = [
    t('templates.placeholder.1'),
    t('templates.placeholder.2'),
    t('templates.placeholder.3'),
    t('templates.placeholder.4'),
    t('templates.placeholder.5'),
    t('templates.placeholder.6'),
    t('templates.placeholder.7'),
  ];

  return (
    <PageFrame>
      <PageHeader
        eyebrow={t('templates.eyebrow')}
        phase={t('templates.phase')}
        title={t('templates.title')}
        description={t('templates.description')}
      />

      <Card padding={6}>
        <VStack gap={4}>
          <HStack justify="between" vAlign="center" wrap="wrap">
            <VStack gap={1}>
              <Heading level={2}>{t('templates.libraryTitle')}</Heading>
              <Text type="supporting" color="secondary">
                {t('templates.libraryDescription')}
              </Text>
            </VStack>
            <Badge variant="warning" label={t('phase.plannedBadge')} />
          </HStack>
          <List hasDividers density="compact">
            {families.map((family) => (
              <ListItem
                key={family}
                label={family}
                startContent={<Icon icon="chevronRight" color="accent" />}
                endContent={<Badge variant="neutral" label={t('phase.plannedBadge')} />}
              />
            ))}
          </List>
        </VStack>
      </Card>

      <PhasePlaceholder
        phase={3}
        title={t('templates.placeholder.title')}
        description={t('templates.placeholder.description')}
        icon={<StudioIcon name="grid" size="lg" color="accent" />}
        capabilities={capabilities}
      >
        <Card variant="muted" padding={6}>
          <HStack gap={3} vAlign="center">
            <StudioIcon name="template" size="lg" color="accent" />
            <VStack gap={1}>
              <Heading level={2}>{t('templates.sizesTitle')}</Heading>
              <Text type="supporting" color="secondary">
                {t('templates.sizesDescription')}
              </Text>
            </VStack>
          </HStack>
        </Card>
      </PhasePlaceholder>
    </PageFrame>
  );
}
