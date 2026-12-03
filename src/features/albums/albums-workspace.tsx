'use client';

import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useDeferredValue, useMemo, useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import { type AlbumStatus, type AlbumSummary } from '@/features/albums/api';
import { CreateAlbumDialog } from '@/features/albums/create-album-dialog';
import { useAlbums } from '@/features/albums/hooks';
import { mmToInches } from '@/lib/print/units';

const PAGE_LIMIT = 50;

const STATUS_VARIANT: Record<AlbumStatus, BadgeVariant> = {
  draft: 'neutral',
  ready: 'blue',
  printed: 'success',
  archived: 'warning',
};

function formatNumber(value: number, fractionDigits = 0): string {
  return value.toFixed(fractionDigits).replace(/\.0+$/, '');
}

function formatMm(value: number): string {
  return formatNumber(value, 1);
}

function formatInches(mm: number): string {
  return formatNumber(mmToInches(mm), 2);
}

function AlbumCard({
  album,
  dateFormatter,
}: {
  album: AlbumSummary;
  dateFormatter: Intl.DateTimeFormat;
}) {
  const { t } = useI18n();
  const pages =
    album.pageCount === 1
      ? t('albums.card.pageOne')
      : t('albums.card.pages', { count: album.pageCount });

  return (
    <Card padding={5} elevation="low">
      <VStack gap={3}>
        <HStack justify="between" vAlign="start" gap={2}>
          <VStack gap={1}>
            <Text weight="semibold" maxLines={2}>
              {album.name}
            </Text>
            <Text type="supporting" color="secondary">
              {t('albums.card.updated', {
                date: dateFormatter.format(new Date(album.updatedAt)),
              })}
            </Text>
          </VStack>
          <Badge
            variant={STATUS_VARIANT[album.status]}
            label={t(`albums.status.${album.status}`)}
          />
        </HStack>

        <HStack gap={1} wrap="wrap">
          <Badge variant="neutral" label={pages} />
          <Badge
            variant="neutral"
            label={t('albums.card.sizeMm', {
              width: formatMm(album.pageWidthMm),
              height: formatMm(album.pageHeightMm),
            })}
          />
          <Badge
            variant="neutral"
            label={t('albums.card.sizeIn', {
              width: formatInches(album.pageWidthMm),
              height: formatInches(album.pageHeightMm),
            })}
          />
          <Badge variant="neutral" label={t('albums.card.dpi', { dpi: album.dpi })} />
        </HStack>

        <HStack justify="end">
          <Button
            label={t('albums.card.openDesigner')}
            href={`/albums/${album.id}`}
            variant="secondary"
            size="sm"
            width="fit-content"
            endContent={<StudioIcon name="arrowRight" />}
          />
        </HStack>
      </VStack>
    </Card>
  );
}

export function AlbumsWorkspace() {
  const { locale, t } = useI18n();
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [limit, setLimit] = useState(PAGE_LIMIT);
  const [isCreateOpen, setCreateOpen] = useState(false);

  const albumsQuery = useAlbums({ limit, offset: 0 });
  const items = albumsQuery.data?.items ?? [];
  const total = albumsQuery.data?.total ?? 0;
  const normalizedSearch = deferredSearch.trim().toLocaleLowerCase(locale);
  const hasSearch = normalizedSearch.length > 0;
  const visibleItems = hasSearch
    ? items.filter((album) => album.name.toLocaleLowerCase(locale).includes(normalizedSearch))
    : items;

  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
    [locale],
  );

  return (
    <VStack gap={6}>
      <Card padding={4}>
        <HStack justify="between" vAlign="end" gap={3} wrap="wrap">
          <HStack gap={3} vAlign="end" wrap="wrap">
            <VStack width={300}>
              <TextInput
                label={t('albums.toolbar.searchLabel')}
                value={search}
                onChange={setSearch}
                placeholder={t('albums.toolbar.searchPlaceholder')}
                startIcon="search"
                hasClear
              />
            </VStack>
            <HStack gap={2} vAlign="center" paddingBlockEnd={1}>
              <Badge
                variant="neutral"
                label={
                  total === 1
                    ? t('albums.toolbar.totalOne')
                    : t('albums.toolbar.total', { count: total })
                }
              />
              {hasSearch && (
                <Text type="supporting" color="secondary">
                  {t('albums.toolbar.filtered', {
                    shown: visibleItems.length,
                    total: items.length,
                  })}
                </Text>
              )}
            </HStack>
          </HStack>
          <Button
            label={t('albums.toolbar.new')}
            variant="primary"
            icon={<StudioIcon name="album" />}
            onClick={() => setCreateOpen(true)}
          />
        </HStack>
      </Card>

      {albumsQuery.isPending ? (
        <Grid columns={{ minWidth: 280, max: 3 }} gap={4}>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Card key={index} padding={5}>
              <VStack gap={3}>
                <HStack justify="between" vAlign="center">
                  <Skeleton width="60%" height={20} index={index} />
                  <Skeleton width={68} height={20} index={index} />
                </HStack>
                <Skeleton width="55%" height={16} index={index} />
                <HStack gap={1} wrap="wrap">
                  <Skeleton width={70} height={20} index={index} />
                  <Skeleton width={110} height={20} index={index} />
                  <Skeleton width={110} height={20} index={index} />
                </HStack>
                <HStack justify="end">
                  <Skeleton width={120} height={30} index={index} />
                </HStack>
              </VStack>
            </Card>
          ))}
        </Grid>
      ) : albumsQuery.isError ? (
        <Banner
          status="error"
          title={t('albums.error.title')}
          description={t('albums.error.description')}
          endContent={
            <Button
              label={t('common.retry')}
              variant="secondary"
              onClick={() => void albumsQuery.refetch()}
            />
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<StudioIcon name="album" size="lg" color="accent" />}
          title={t('albums.empty.title')}
          description={t('albums.empty.description')}
          headingLevel={2}
          actions={
            <Button
              label={t('albums.empty.create')}
              variant="primary"
              onClick={() => setCreateOpen(true)}
            />
          }
        />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          icon={<StudioIcon name="search" size="lg" color="secondary" />}
          title={t('albums.empty.searchTitle')}
          description={t('albums.empty.searchDescription')}
          headingLevel={2}
          actions={
            <Button
              label={t('albums.empty.clearSearch')}
              variant="secondary"
              onClick={() => setSearch('')}
            />
          }
        />
      ) : (
        <Grid columns={{ minWidth: 280, max: 3 }} gap={4}>
          {visibleItems.map((album) => (
            <AlbumCard key={album.id} album={album} dateFormatter={dateFormatter} />
          ))}
        </Grid>
      )}

      {!albumsQuery.isPending && items.length < total && (
        <HStack justify="center">
          <Button
            label={t('albums.loadMore')}
            variant="secondary"
            isLoading={albumsQuery.isFetching}
            onClick={() => setLimit((current) => current + PAGE_LIMIT)}
          />
        </HStack>
      )}

      {isCreateOpen && <CreateAlbumDialog isOpen onOpenChange={setCreateOpen} />}
    </VStack>
  );
}
