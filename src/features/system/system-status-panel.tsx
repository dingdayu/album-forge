'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { Database, FolderOpen, HardDrive, Server } from 'lucide-react';

import { useI18n } from '@/app/i18n-provider';
import { useSystemStatus } from '@/features/system/hooks';

type Tone = 'success' | 'error' | 'warning' | 'secondary';

interface StatusCard {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
  tone: Tone;
}

function checkByName(
  checks:
    | Array<{
        name: string;
        status: 'ok' | 'error';
        latencyMs: number | null;
        detail: string | null;
      }>
    | undefined,
  name: string,
) {
  return checks?.find((check) => check.name === name);
}

export function SystemStatusPanel() {
  const { t } = useI18n();
  const { info, readiness, isChecking, isOffline } = useSystemStatus();

  if (isChecking && !info.data && !readiness.data) {
    return (
      <Grid columns={{ minWidth: 240, max: 4 }} gap={3}>
        {[0, 1, 2, 3].map((index) => (
          <Card key={index} padding={4}>
            <Skeleton height={96} index={index} />
          </Card>
        ))}
      </Grid>
    );
  }

  if (isOffline) {
    return (
      <Banner
        status="error"
        title={t('status.offlineTitle')}
        description={t('status.offlineDescription')}
        endContent={
          <Button
            label={t('common.retry')}
            variant="secondary"
            onClick={() => {
              void info.refetch();
              void readiness.refetch();
            }}
          />
        }
      />
    );
  }

  const database = checkByName(readiness.data?.checks, 'database');
  const storage = checkByName(readiness.data?.checks, 'storage');
  const roots = info.data?.filesystemRoots ?? [];
  const availableRoots = roots.filter((root) => root.available).length;

  const cards: StatusCard[] = [
    {
      label: t('status.api'),
      value: info.data ? t('status.online') : t('common.unknown'),
      detail: info.data
        ? `v${info.data.version} · ${info.data.environment}`
        : t('status.waitingResponse'),
      icon: <Icon icon={Server} color="success" />,
      tone: 'success',
    },
    {
      label: t('status.database'),
      value:
        database?.status === 'ok'
          ? t('status.ready')
          : database?.status === 'error'
            ? t('status.unavailable')
            : t('status.checking'),
      detail:
        database?.latencyMs != null
          ? t('status.postgresLatency', { ms: database.latencyMs })
          : (database?.detail ?? t('status.readinessPending')),
      icon: <Icon icon={Database} color={database?.status === 'ok' ? 'success' : 'error'} />,
      tone:
        database?.status === 'ok'
          ? 'success'
          : database?.status === 'error'
            ? 'error'
            : 'secondary',
    },
    {
      label: t('status.storage'),
      value:
        storage?.status === 'ok'
          ? t('status.ready')
          : storage?.status === 'error'
            ? t('status.unavailable')
            : t('status.checking'),
      detail: info.data?.storageBackend === 's3' ? t('status.s3Storage') : t('status.localStorage'),
      icon: <Icon icon={HardDrive} color={storage?.status === 'ok' ? 'success' : 'error'} />,
      tone:
        storage?.status === 'ok' ? 'success' : storage?.status === 'error' ? 'error' : 'secondary',
    },
    {
      label: t('status.photoRoots'),
      value:
        roots.length === 0
          ? t('status.noneConfigured')
          : t('status.rootsReady', {
              available: availableRoots,
              total: roots.length,
            }),
      detail:
        roots.length > 0 ? roots.map((root) => root.label).join(', ') : t('status.rootsHelper'),
      icon: <Icon icon={FolderOpen} color={roots.length === 0 ? 'warning' : 'success'} />,
      tone:
        roots.length === 0 ? 'warning' : availableRoots === roots.length ? 'success' : 'warning',
    },
  ];

  return (
    <VStack gap={3}>
      <Grid columns={{ minWidth: 240, max: 4 }} gap={3}>
        {cards.map((card) => (
          <Card key={card.label} padding={4} elevation="low">
            <VStack gap={2}>
              <HStack justify="between" vAlign="center">
                <Text type="label" color="secondary">
                  {card.label}
                </Text>
                {card.icon}
              </HStack>
              <Text size="lg" weight="semibold">
                {card.value}
              </Text>
              <Text type="supporting" color="secondary" maxLines={2}>
                {card.detail}
              </Text>
            </VStack>
          </Card>
        ))}
      </Grid>
      {readiness.data?.status === 'degraded' && (
        <Banner
          status="warning"
          title={t('status.degradedTitle')}
          description={t('status.degradedDescription')}
        />
      )}
      {info.data && (
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Badge
            variant={info.data.aiConfigured ? 'success' : 'neutral'}
            label={info.data.aiConfigured ? t('status.aiConfigured') : t('status.aiNotConfigured')}
          />
          <Badge
            variant="neutral"
            label={
              info.data.storageBackend === 's3' ? t('status.storageS3') : t('status.storageLocal')
            }
          />
        </HStack>
      )}
    </VStack>
  );
}
