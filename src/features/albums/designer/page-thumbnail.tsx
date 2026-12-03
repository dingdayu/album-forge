'use client';

import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';

import { useI18n } from '@/app/i18n-provider';
import type { AlbumPageDetail } from '@/lib/albums/types';

export function MiniPage({
  page,
  isActive = false,
}: {
  page: AlbumPageDetail;
  isActive?: boolean;
}) {
  const width = page.pageWidthMm;
  const height = page.pageHeightMm;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      style={{ display: 'block', width: '100%', height: '100%' }}
    >
      <rect x={0} y={0} width={width} height={height} fill="var(--color-background-card)" />
      {[...page.frames]
        .toSorted(
          (left, right) =>
            (left.zIndex ?? 0) - (right.zIndex ?? 0) || left.position - right.position,
        )
        .map((frame) => (
          <rect
            key={frame.id}
            x={frame.x * width}
            y={frame.y * height}
            width={frame.width * width}
            height={frame.height * height}
            fill={frame.assetId ? 'var(--color-background-muted)' : 'transparent'}
            stroke={
              isActive && page.frames[0]?.id === frame.id
                ? 'var(--color-accent)'
                : 'var(--color-border-emphasized)'
            }
            strokeWidth={Math.max(0.5, width * 0.004)}
            strokeDasharray={frame.assetId ? undefined : '2 2'}
          />
        ))}
    </svg>
  );
}

export function PageThumbnail({
  page,
  isSelected,
  onSelect,
  width,
}: {
  page: AlbumPageDetail;
  isSelected: boolean;
  onSelect: () => void;
  width?: number | string;
}) {
  const { t } = useI18n();

  return (
    <SelectableCard
      label={t('designer.pages.page', { number: page.position + 1 })}
      isSelected={isSelected}
      onChange={() => onSelect()}
      padding={1}
      width={width}
    >
      <VStack gap={1}>
        <AspectRatio ratio={page.pageWidthMm / page.pageHeightMm}>
          <MiniPage page={page} isActive={isSelected} />
        </AspectRatio>
        <Text type="supporting" color={isSelected ? 'accent' : 'secondary'} maxLines={1}>
          {t('designer.pages.page', { number: page.position + 1 })}
        </Text>
      </VStack>
    </SelectableCard>
  );
}
