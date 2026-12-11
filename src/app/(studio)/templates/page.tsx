import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { Metadata } from 'next';

import { PageFrame } from '@/components/page-frame';
import { PageHeader } from '@/components/page-header';
import { StudioIcon } from '@/components/studio-icon';
import { TemplateGallery } from '@/features/albums/template-gallery';
import { getTemplate, listTemplates } from '@/lib/albums/templates';
import type { TemplateDetail } from '@/lib/albums/types';
import { getServerI18n } from '@/lib/i18n/server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t('nav.templates') };
}

export default async function TemplatesPage() {
  const { t } = await getServerI18n();
  const templates = listTemplates()
    .map((summary) => getTemplate(summary.slug))
    .filter((template): template is TemplateDetail => template !== null);

  return (
    <PageFrame>
      <PageHeader
        eyebrow={t('templates.eyebrow')}
        phase={t('templates.phase')}
        title={t('templates.title')}
        description={t('templates.description')}
      />

      <Card variant="muted" padding={6}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <StudioIcon name="template" size="lg" color="accent" />
          <VStack gap={1}>
            <Heading level={2}>{t('templates.libraryTitle')}</Heading>
            <Text type="supporting" color="secondary">
              {t('templates.libraryDescription')}
            </Text>
          </VStack>
        </HStack>
      </Card>

      <TemplateGallery templates={templates} />
    </PageFrame>
  );
}
