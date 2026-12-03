'use client';

import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import type { AlbumPageDetail, TemplateFrame } from '@/lib/albums/types';
import { useAssets } from '@/features/library/hooks';
import { templateLabelKey } from '@/features/albums/template-labels';
import { useTemplate, useTemplates } from '@/features/albums/hooks';

import { PageThumbnail } from './page-thumbnail';

function TemplatePreview({
  pageWidthMm,
  pageHeightMm,
  frames,
}: {
  pageWidthMm: number;
  pageHeightMm: number;
  frames: TemplateFrame[];
}) {
  return (
    <svg
      viewBox={`0 0 ${pageWidthMm} ${pageHeightMm}`}
      aria-hidden="true"
      style={{ display: 'block', width: '100%', height: '100%' }}
    >
      <rect
        x={0}
        y={0}
        width={pageWidthMm}
        height={pageHeightMm}
        fill="var(--color-background-card)"
        stroke="var(--color-border)"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      {frames.map((frame, index) => (
        <rect
          key={index}
          x={frame.x * pageWidthMm}
          y={frame.y * pageHeightMm}
          width={frame.width * pageWidthMm}
          height={frame.height * pageHeightMm}
          fill="var(--color-background-muted)"
          stroke="var(--color-border-emphasized)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

export function AssetsPanel({
  canPlace,
  onPlace,
}: {
  canPlace: boolean;
  onPlace: (assetId: string) => void;
}) {
  const { t } = useI18n();
  const assetsQuery = useAssets({ limit: 60, sort: 'importedAt', order: 'desc' });
  const items = assetsQuery.data?.items ?? [];

  return (
    <VStack gap={3}>
      <Text type="supporting" color="secondary">
        {t('designer.assets.hint')}
      </Text>

      {assetsQuery.isPending ? (
        <Grid columns={{ minWidth: 112, max: 2 }} gap={2}>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} height={104} index={index} />
          ))}
        </Grid>
      ) : assetsQuery.isError ? (
        <Banner
          status="error"
          title={t('albums.error.title')}
          endContent={
            <Button
              label={t('common.retry')}
              variant="ghost"
              size="sm"
              onClick={() => void assetsQuery.refetch()}
            />
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          isCompact
          title={t('designer.assets.empty')}
          description={t('library.empty.description')}
        />
      ) : (
        <Grid columns={{ minWidth: 112, max: 2 }} gap={2}>
          {items.map((asset) => (
            <ClickableCard
              key={asset.id}
              label={t('library.card.select', { name: asset.filename })}
              onClick={() => {
                if (canPlace) onPlace(asset.id);
              }}
              isDisabled={!canPlace}
              padding={1}
              elevation="low"
            >
              <VStack gap={1}>
                <AspectRatio ratio={4 / 3} fit="cover">
                  <img src={asset.thumbnailUrl} alt="" loading="lazy" />
                </AspectRatio>
                <Text type="supporting" maxLines={1}>
                  {asset.filename}
                </Text>
              </VStack>
            </ClickableCard>
          ))}
        </Grid>
      )}
    </VStack>
  );
}

export function PagesPanel({
  pages,
  activePageId,
  onSelect,
  onAdd,
  onRequestDelete,
}: {
  pages: AlbumPageDetail[];
  activePageId: string | null;
  onSelect: (pageId: string) => void;
  onAdd: () => void;
  onRequestDelete: () => void;
}) {
  const { t } = useI18n();

  return (
    <VStack gap={3}>
      <HStack gap={2} wrap="wrap">
        <Button
          label={t('designer.pages.add')}
          variant="secondary"
          size="sm"
          icon={<StudioIcon name="plus" />}
          onClick={onAdd}
        />
        <Button
          label={t('designer.pages.delete')}
          variant="ghost"
          size="sm"
          icon={<StudioIcon name="trash" />}
          isDisabled={!activePageId}
          onClick={onRequestDelete}
        />
      </HStack>

      {pages.length === 0 ? (
        <EmptyState
          isCompact
          title={t('designer.pages.empty')}
          description={t('designer.templates.hint')}
          actions={
            <Button label={t('designer.pages.addFirst')} variant="primary" onClick={onAdd} />
          }
        />
      ) : (
        <VStack gap={2}>
          {pages.map((page) => (
            <PageThumbnail
              key={page.id}
              page={page}
              isSelected={page.id === activePageId}
              onSelect={() => onSelect(page.id)}
              width="100%"
            />
          ))}
        </VStack>
      )}
    </VStack>
  );
}

function TemplateCard({
  slug,
  name,
  pageWidthMm,
  pageHeightMm,
  frameCount,
  isDisabled,
  onApply,
}: {
  slug: string;
  name: string;
  pageWidthMm: number;
  pageHeightMm: number;
  frameCount: number;
  isDisabled: boolean;
  onApply: (slug: string) => void;
}) {
  const { t } = useI18n();
  const templateQuery = useTemplate(slug);
  const frames = templateQuery.data?.template.frames ?? [];
  const labelKey = templateLabelKey(slug);
  const displayName = labelKey ? t(labelKey) : name;

  return (
    <ClickableCard
      label={displayName}
      onClick={() => {
        if (!isDisabled) onApply(slug);
      }}
      isDisabled={isDisabled}
      padding={2}
      elevation="low"
    >
      <VStack gap={2}>
        <AspectRatio ratio={pageWidthMm / pageHeightMm}>
          <TemplatePreview pageWidthMm={pageWidthMm} pageHeightMm={pageHeightMm} frames={frames} />
        </AspectRatio>
        <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
          <VStack gap={0.5}>
            <Text type="supporting" weight="semibold" maxLines={1}>
              {displayName}
            </Text>
            <Text type="supporting" color="secondary">
              {t('designer.templates.frames', { count: frameCount })}
            </Text>
          </VStack>
          <Badge
            variant="neutral"
            label={`${Math.round(pageWidthMm)} × ${Math.round(pageHeightMm)} mm`}
          />
        </HStack>
      </VStack>
    </ClickableCard>
  );
}

export function TemplatesPanel({
  activePage,
  onApply,
}: {
  activePage: AlbumPageDetail | null;
  onApply: (slug: string) => void;
}) {
  const { t } = useI18n();
  const templatesQuery = useTemplates();
  const items = templatesQuery.data?.items ?? [];

  return (
    <VStack gap={3}>
      <Text type="supporting" color="secondary">
        {t('designer.templates.hint')}
      </Text>

      {templatesQuery.isPending ? (
        <VStack gap={2}>
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} height={120} index={index} />
          ))}
        </VStack>
      ) : templatesQuery.isError ? (
        <Banner
          status="error"
          title={t('albums.create.template.errorTitle')}
          description={t('albums.create.template.errorDescription')}
          endContent={
            <Button
              label={t('common.retry')}
              variant="ghost"
              size="sm"
              onClick={() => void templatesQuery.refetch()}
            />
          }
        />
      ) : (
        <VStack gap={2}>
          {items.map((template) => (
            <TemplateCard
              key={template.slug}
              slug={template.slug}
              name={template.name}
              pageWidthMm={template.pageWidthMm}
              pageHeightMm={template.pageHeightMm}
              frameCount={template.frameCount}
              isDisabled={!activePage || template.frameCount === 0}
              onApply={onApply}
            />
          ))}
        </VStack>
      )}
    </VStack>
  );
}
