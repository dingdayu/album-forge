import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { Metadata } from 'next';

import { PageFrame } from '@/components/page-frame';
import { PageHeader } from '@/components/page-header';
import { StudioIcon } from '@/components/studio-icon';
import { SystemStatusPanel } from '@/features/system/system-status-panel';
import { getServerI18n } from '@/lib/i18n/server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t('nav.dashboard') };
}

export default async function DashboardPage() {
  const { t } = await getServerI18n();

  const workflow = [
    {
      number: '01',
      title: t('dashboard.workflow.import.title'),
      phase: t('dashboard.workflow.import.phase'),
      description: t('dashboard.workflow.import.description'),
      icon: <StudioIcon name="images" size="lg" color="accent" />,
      badge: t('dashboard.workflow.import.badge'),
      variant: 'success' as const,
    },
    {
      number: '02',
      title: t('dashboard.workflow.compose.title'),
      phase: t('dashboard.workflow.compose.phase'),
      description: t('dashboard.workflow.compose.description'),
      icon: <StudioIcon name="crop" size="lg" color="accent" />,
      badge: t('dashboard.workflow.compose.badge'),
      variant: 'warning' as const,
    },
    {
      number: '03',
      title: t('dashboard.workflow.arrange.title'),
      phase: t('dashboard.workflow.arrange.phase'),
      description: t('dashboard.workflow.arrange.description'),
      icon: <StudioIcon name="template" size="lg" color="accent" />,
      badge: t('dashboard.workflow.arrange.badge'),
      variant: 'neutral' as const,
    },
    {
      number: '04',
      title: t('dashboard.workflow.print.title'),
      phase: t('dashboard.workflow.print.phase'),
      description: t('dashboard.workflow.print.description'),
      icon: <StudioIcon name="printer" size="lg" color="accent" />,
      badge: t('dashboard.workflow.print.badge'),
      variant: 'neutral' as const,
    },
  ];

  const working = [
    'dashboard.working.1',
    'dashboard.working.2',
    'dashboard.working.3',
    'dashboard.working.4',
    'dashboard.working.5',
    'dashboard.working.6',
    'dashboard.working.7',
    'dashboard.working.8',
  ] as const;
  const next = [
    'dashboard.next.1',
    'dashboard.next.2',
    'dashboard.next.3',
    'dashboard.next.4',
    'dashboard.next.5',
  ] as const;

  return (
    <PageFrame>
      <Card variant="muted" padding={8}>
        <VStack gap={6}>
          <PageHeader
            eyebrow={t('dashboard.eyebrow')}
            phase={t('dashboard.phase')}
            type="display-2"
            title={t('dashboard.title')}
            description={t('dashboard.description')}
            actions={
              <>
                <Button
                  label={t('dashboard.openLibrary')}
                  href="/albums"
                  variant="primary"
                  icon={<StudioIcon name="images" />}
                />
                <Button
                  label={t('dashboard.explorePlan')}
                  href="/albums"
                  variant="secondary"
                  endContent={<StudioIcon name="arrowRight" />}
                />
              </>
            }
          />
          <HStack gap={2} wrap="wrap">
            <Badge variant="success" label={t('dashboard.badge.selfHosted')} />
            <Badge variant="neutral" label={t('dashboard.badge.postgres')} />
            <Badge variant="neutral" label={t('dashboard.badge.storage')} />
            <Badge variant="neutral" label={t('dashboard.badge.ai')} />
          </HStack>
        </VStack>
      </Card>

      <VStack gap={3}>
        <HStack justify="between" vAlign="end" wrap="wrap">
          <VStack gap={1}>
            <Heading level={2}>{t('dashboard.statusTitle')}</Heading>
            <Text color="secondary" as="p">
              {t('dashboard.statusDescription')}
            </Text>
          </VStack>
          <Badge variant="success" label={t('dashboard.phaseRunning')} />
        </HStack>
        <SystemStatusPanel />
      </VStack>

      <VStack gap={3}>
        <VStack gap={1}>
          <Heading level={2}>{t('dashboard.workflowTitle')}</Heading>
          <Text color="secondary" as="p" textWrap="pretty">
            {t('dashboard.workflowDescription')}
          </Text>
        </VStack>
        <Grid columns={{ minWidth: 240, max: 4 }} gap={3}>
          {workflow.map((step) => (
            <Card key={step.number} padding={5} elevation="low">
              <VStack gap={3}>
                <HStack justify="between" vAlign="center">
                  <Badge variant="neutral" label={step.number} />
                  <Text type="label" color="secondary">
                    {step.phase}
                  </Text>
                </HStack>
                {step.icon}
                <VStack gap={1}>
                  <Heading level={3}>{step.title}</Heading>
                  <Text type="supporting" color="secondary">
                    {step.description}
                  </Text>
                </VStack>
                <Badge variant={step.variant} label={step.badge} />
              </VStack>
            </Card>
          ))}
        </Grid>
      </VStack>

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={6}>
          <VStack gap={4}>
            <VStack gap={1}>
              <Text type="label" color="accent">
                {t('dashboard.workingEyebrow')}
              </Text>
              <Heading level={2}>{t('dashboard.workingTitle')}</Heading>
            </VStack>
            <List hasDividers density="compact">
              {working.map((key) => (
                <ListItem
                  key={key}
                  label={t(key)}
                  startContent={<Icon icon="check" color="success" />}
                />
              ))}
            </List>
          </VStack>
        </Card>

        <Card variant="muted" padding={6}>
          <VStack gap={4}>
            <VStack gap={1}>
              <HStack gap={2} vAlign="center">
                <Badge variant="warning" label={t('dashboard.nextBadge')} />
                <StudioIcon name="sparkles" color="accent" />
              </HStack>
              <Heading level={2}>{t('dashboard.nextTitle')}</Heading>
              <Text type="supporting" color="secondary" as="p">
                {t('dashboard.nextDescription')}
              </Text>
            </VStack>
            <List hasDividers density="compact">
              {next.map((key) => (
                <ListItem
                  key={key}
                  label={t(key)}
                  startContent={<Icon icon="chevronRight" color="accent" />}
                />
              ))}
            </List>
            <Button
              label={t('dashboard.nextCta')}
              href="/albums"
              variant="secondary"
              endContent={<StudioIcon name="arrowRight" />}
            />
          </VStack>
        </Card>
      </Grid>

      <HStack gap={2} vAlign="center" wrap="wrap">
        <Badge variant="neutral" label={t('dashboard.badge.selfHosted')} />
        <Text type="supporting" color="secondary">
          {t('dashboard.footer')}
        </Text>
      </HStack>
    </PageFrame>
  );
}
