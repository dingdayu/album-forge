import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { Metadata } from 'next';

import { LanguagePreference } from '@/components/language-preference';
import { PageFrame } from '@/components/page-frame';
import { PageHeader } from '@/components/page-header';
import { StudioIcon } from '@/components/studio-icon';
import { AiSettingsForm } from '@/features/system/ai-settings-form';
import { ThemePreference } from '@/components/theme-preference';
import { getServerI18n } from '@/lib/i18n/server';
import { getSystemInfo } from '@/lib/system/info';

export const dynamic = 'force-dynamic';

const ENDPOINTS = [
  '/api/v1/health/live',
  '/api/v1/health/ready',
  '/api/v1/health/version',
  '/api/v1/system/info',
  '/api/v1/filesystem/roots',
  '/api/v1/assets',
  '/api/v1/ai/status',
];

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t('settings.title') };
}

export default async function SettingsPage() {
  const { t } = await getServerI18n();
  const info = await getSystemInfo();
  const availableRoots = info.filesystemRoots.filter((root) => root.available).length;

  const features = [
    {
      label: t('settings.feature.photoLibrary'),
      phase: t('common.phase', { phase: '2' }),
      enabled: info.features.photoLibrary,
      analysis: false,
    },
    {
      label: t('settings.feature.albumDesigner'),
      phase: t('common.phase', { phase: '3' }),
      enabled: info.features.albumDesigner,
      analysis: false,
    },
    {
      label: t('settings.feature.aiAssistant'),
      phase: t('common.phase', { phase: '4' }),
      enabled: info.features.aiAssistant,
      analysis: true,
      configured: info.ai.configured,
    },
    {
      label: t('settings.feature.printExport'),
      phase: t('common.phase', { phase: '5' }),
      enabled: info.features.printExport,
      analysis: false,
    },
  ];

  return (
    <PageFrame>
      <PageHeader
        eyebrow={t('settings.eyebrow')}
        title={t('settings.title')}
        description={t('settings.description')}
      />

      <Banner
        status="info"
        title={t('settings.banner.title')}
        description={t('settings.banner.description')}
      />

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={6}>
          <VStack gap={4}>
            <Heading level={2}>{t('settings.runtime.title')}</Heading>
            <List hasDividers density="compact">
              <ListItem
                label={t('settings.application')}
                endContent={
                  <Text type="code">
                    {info.name} v{info.version}
                  </Text>
                }
              />
              <ListItem
                label={t('settings.environment')}
                endContent={<Badge variant="neutral" label={info.environment} />}
              />
              <ListItem
                label={t('settings.api')}
                endContent={<Text type="code">{info.apiVersion}</Text>}
              />
              <ListItem
                label={t('settings.uploadLimit')}
                endContent={
                  <Badge
                    variant="neutral"
                    label={t('settings.uploadLimitValue', { mb: info.maxUploadMb })}
                  />
                }
              />
              <ListItem
                label={t('settings.storageBackend')}
                endContent={
                  <Badge
                    variant={info.storageBackend === 's3' ? 'info' : 'neutral'}
                    label={
                      info.storageBackend === 's3'
                        ? t('settings.storageS3')
                        : t('settings.storageLocal')
                    }
                  />
                }
              />
              <ListItem
                label={t('settings.aiGateway')}
                endContent={
                  <Badge
                    variant={info.aiConfigured ? 'success' : 'neutral'}
                    label={
                      info.aiConfigured ? t('settings.configured') : t('settings.notConfigured')
                    }
                  />
                }
              />
            </List>
          </VStack>
        </Card>

        <Card padding={6}>
          <VStack gap={4}>
            <HStack justify="between" vAlign="center">
              <Heading level={2}>{t('settings.ai.title')}</Heading>
              <Badge
                variant={info.ai.configured ? 'success' : 'neutral'}
                label={info.ai.configured ? t('settings.configured') : t('settings.notConfigured')}
              />
            </HStack>
            <List hasDividers density="compact">
              <ListItem
                label={t('settings.ai.provider')}
                endContent={<Text type="code">{info.ai.provider}</Text>}
              />
              <ListItem
                label={t('settings.ai.visionModel')}
                endContent={<Text type="code">{info.ai.visionModel ?? '—'}</Text>}
              />
              <ListItem
                label={t('settings.ai.textModel')}
                endContent={<Text type="code">{info.ai.textModel ?? '—'}</Text>}
              />
              <ListItem
                label={t('settings.ai.structuredOutputs')}
                endContent={
                  <Badge
                    variant={info.ai.structuredOutputs ? 'success' : 'neutral'}
                    label={
                      info.ai.structuredOutputs
                        ? t('settings.ai.enabled')
                        : t('settings.ai.jsonFallback')
                    }
                  />
                }
              />
              <ListItem
                label={t('settings.ai.agents')}
                endContent={<Badge variant="info" label={info.ai.mastraAgents.join(', ')} />}
              />
            </List>
            <Text type="supporting" color="secondary">
              {t('settings.ai.note')}
            </Text>
            <AiSettingsForm />
          </VStack>
        </Card>

        <Card padding={6}>
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={2}>{t('settings.appearance.title')}</Heading>
              <Text type="supporting" color="secondary">
                {t('settings.appearance.description')}
              </Text>
            </VStack>
            <ThemePreference />
          </VStack>
        </Card>

        <Card padding={6}>
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={2}>{t('settings.language.title')}</Heading>
              <Text type="supporting" color="secondary">
                {t('settings.language.description')}
              </Text>
            </VStack>
            <LanguagePreference />
          </VStack>
        </Card>

        <Card padding={6}>
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={2}>{t('settings.features.title')}</Heading>
              <Text type="supporting" color="secondary">
                {t('settings.features.description')}
              </Text>
            </VStack>
            <List hasDividers density="compact">
              {features.map((feature) => (
                <ListItem
                  key={feature.label}
                  label={feature.label}
                  endContent={
                    <Badge
                      variant={feature.enabled ? 'success' : 'neutral'}
                      label={
                        feature.enabled
                          ? feature.analysis
                            ? feature.configured === false
                              ? t('settings.status.needsAi')
                              : t('settings.status.analysisReady')
                            : t('settings.status.ready')
                          : t('settings.status.planned', { phase: feature.phase })
                      }
                    />
                  }
                />
              ))}
            </List>
          </VStack>
        </Card>

        <Card padding={6}>
          <VStack gap={4}>
            <HStack justify="between" vAlign="center">
              <Heading level={2}>{t('settings.roots.title')}</Heading>
              <Badge
                variant={availableRoots === info.filesystemRoots.length ? 'success' : 'warning'}
                label={t('settings.roots.count', {
                  available: availableRoots,
                  total: info.filesystemRoots.length,
                })}
              />
            </HStack>
            {info.filesystemRoots.length === 0 ? (
              <Text type="supporting" color="secondary">
                {t('settings.roots.none')}
              </Text>
            ) : (
              <List hasDividers density="compact">
                {info.filesystemRoots.map((root) => (
                  <ListItem
                    key={root.id}
                    label={root.label}
                    description={
                      <Text type="supporting">{t('settings.roots.id', { id: root.id })}</Text>
                    }
                    startContent={<StudioIcon name="folder" color="secondary" />}
                    endContent={
                      <HStack gap={2} vAlign="center">
                        {root.readOnly && <Badge variant="neutral" label={t('common.readOnly')} />}
                        <Badge
                          variant={root.available ? 'success' : 'error'}
                          label={root.available ? t('common.available') : t('common.unavailable')}
                        />
                      </HStack>
                    }
                  />
                ))}
              </List>
            )}
          </VStack>
        </Card>

        <Card padding={6}>
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={2}>{t('settings.api.title')}</Heading>
              <Text type="supporting" color="secondary">
                {t('settings.api.description')}
              </Text>
            </VStack>
            <List hasDividers density="compact">
              {ENDPOINTS.map((endpoint) => (
                <ListItem
                  key={endpoint}
                  label={<Text type="code">{endpoint}</Text>}
                  endContent={
                    <Link href={endpoint} isExternalLink>
                      {t('common.open')}
                    </Link>
                  }
                />
              ))}
            </List>
          </VStack>
        </Card>
      </Grid>
    </PageFrame>
  );
}
