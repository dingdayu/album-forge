'use client';

import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';

import { useI18n } from '@/app/i18n-provider';
import type { AssetSummary } from '@/lib/assets/types';

function formatDate(value: string | null, locale: string): string {
  if (!value) {
    return '';
  }
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(value));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatType(mimeType: string): string {
  const subtype = mimeType.split('/')[1] ?? mimeType;
  return subtype.toUpperCase();
}

export function PhotoCard({
  asset,
  isSelected,
  onSelect,
  onOpen,
}: {
  asset: AssetSummary;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  onOpen: () => void;
}) {
  const { locale, t } = useI18n();
  const dimensions =
    asset.widthPx && asset.heightPx
      ? `${asset.widthPx} × ${asset.heightPx}`
      : t('library.card.unknownSize');
  const date = asset.capturedAt
    ? formatDate(asset.capturedAt, locale)
    : t('library.card.imported', { date: formatDate(asset.importedAt, locale) });

  return (
    <Card padding={0} elevation="low">
      <VStack gap={0}>
        <AspectRatio ratio={4 / 3} fit="cover">
          <img src={asset.thumbnailUrl} alt={asset.filename} loading="lazy" />
        </AspectRatio>
        <VStack gap={2} padding={3}>
          <HStack justify="between" vAlign="start" gap={2}>
            <VStack gap={1}>
              <Text weight="semibold" maxLines={1}>
                {asset.filename}
              </Text>
              <Text type="supporting" color="secondary" maxLines={1}>
                {date}
              </Text>
            </VStack>
            <CheckboxInput
              label={t('library.card.select', { name: asset.filename })}
              isLabelHidden
              value={isSelected}
              onChange={onSelect}
            />
          </HStack>
          <HStack gap={1} wrap="wrap">
            <Badge variant="neutral" label={dimensions} />
            <Badge variant="neutral" label={formatType(asset.mimeType)} />
            <Badge variant="neutral" label={formatBytes(asset.sizeBytes)} />
          </HStack>
          <HStack justify="end">
            <Button
              label={t('common.open')}
              variant="ghost"
              size="sm"
              width="fit-content"
              onClick={onOpen}
            />
          </HStack>
        </VStack>
      </VStack>
    </Card>
  );
}
