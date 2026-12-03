'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Lightbox } from '@astryxdesign/core/Lightbox';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useQueryClient } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import { libraryApi } from '@/features/library/api';
import { useAssets } from '@/features/library/hooks';
import { PhotoCard } from '@/features/library/photo-card';
import { RootImportDialog } from '@/features/library/root-import-dialog';
import type { AssetListQuery } from '@/lib/assets/types';
import type { FilesystemRootInfo as RootInfo } from '@/lib/api-types';
import { ApiError } from '@/lib/api/client';

type SortKey = NonNullable<AssetListQuery['sort']>;

const SORT_OPTIONS = ['importedAt', 'capturedAt', 'filename', 'fileSize'] as const;

const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp,image/tiff,image/heic,image/avif';

function toFileArray(value: File | File[] | null): File[] | null {
  if (!value) return null;
  return Array.isArray(value) ? value : [value];
}

export function LibraryWorkspace({
  roots,
  maxUploadMb,
}: {
  roots: RootInfo[];
  maxUploadMb: number;
}) {
  const { t } = useI18n();
  const [files, setFiles] = useState<File[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{
    status: 'success' | 'warning' | 'error' | 'info';
    title: string;
    description?: string;
  } | null>(null);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [sort, setSort] = useState<SortKey>('importedAt');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [limit, setLimit] = useState(40);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const queryClient = useQueryClient();

  const assetsQuery = useAssets({
    q: deferredSearch.trim() || undefined,
    sort,
    order,
    limit,
  });
  const items = assetsQuery.data?.items ?? [];
  const allSelected = items.length > 0 && items.every((asset) => selected.has(asset.id));
  const someSelected = items.some((asset) => selected.has(asset.id));

  function toggleSelected(id: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(items.map((asset) => asset.id)) : new Set());
  }

  async function uploadSelected() {
    const chosen = files ?? [];
    if (chosen.length === 0) return;

    setUploading(true);
    setMessage(null);
    let imported = 0;
    let duplicates = 0;
    const errors: string[] = [];

    for (const file of chosen) {
      try {
        const result = await libraryApi.upload(file);
        if (result.duplicate) duplicates += 1;
        else imported += 1;
      } catch (error) {
        errors.push(
          `${file.name}: ${error instanceof ApiError ? error.message : t('library.message.uploadFailed')}`,
        );
      }
    }

    await queryClient.invalidateQueries({ queryKey: ['assets'] });
    setFiles(null);
    setUploading(false);

    if (errors.length > 0) {
      setMessage({
        status: 'warning',
        title: t('library.message.failed.title', {
          imported,
          duplicates,
          failed: errors.length,
        }),
        description: errors.slice(0, 3).join(' '),
      });
    } else if (imported === 0 && duplicates > 0) {
      setMessage({
        status: 'info',
        title: t('library.message.duplicate.title'),
        description: t('library.message.duplicate.description'),
      });
    } else {
      setMessage({
        status: 'success',
        title:
          imported === 1
            ? t('library.message.imported.titleOne')
            : t('library.message.imported.title', { count: imported }),
        description:
          duplicates > 0
            ? duplicates === 1
              ? t('library.message.imported.descriptionOne')
              : t('library.message.imported.description', { count: duplicates })
            : undefined,
      });
    }
  }

  const media = items.map((asset) => ({
    src: asset.contentUrl,
    alt: asset.filename,
    caption: `${asset.filename} · ${asset.widthPx ?? '?'} × ${asset.heightPx ?? '?'}`,
  }));

  return (
    <VStack gap={6}>
      <Card padding={4}>
        <VStack gap={4}>
          <FileInput
            label={t('library.upload.title')}
            description={t('library.upload.description', { mb: maxUploadMb })}
            value={files}
            onChange={(value) => setFiles(toFileArray(value))}
            accept={ACCEPTED_TYPES}
            isMultiple
            maxFiles={20}
            maxSize={maxUploadMb * 1024 * 1024}
          />
          <HStack justify="between" vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary">
              {t('library.upload.hasher')}
            </Text>
            <Button
              label={
                files?.length === 1
                  ? t('library.upload.buttonOne')
                  : t('library.upload.button', { count: files?.length ?? 0 })
              }
              variant="primary"
              isDisabled={!files?.length || uploading}
              isLoading={uploading}
              onClick={() => void uploadSelected()}
            />
          </HStack>
        </VStack>
      </Card>

      {message && (
        <Banner
          status={message.status}
          title={message.title}
          description={message.description}
          isDismissable
          onDismiss={() => setMessage(null)}
        />
      )}

      <Card padding={4}>
        <HStack gap={3} wrap="wrap" vAlign="end">
          <VStack width={260}>
            <TextInput
              label={t('library.search.label')}
              value={search}
              onChange={setSearch}
              placeholder={t('library.search.placeholder')}
              startIcon="search"
              hasClear
            />
          </VStack>
          <VStack width={190}>
            <Selector
              label={t('library.sort.label')}
              options={SORT_OPTIONS.map((value) => ({
                value,
                label: t(`library.sort.${value}` as const),
              }))}
              value={sort}
              onChange={(value) => {
                if (value) setSort(value as SortKey);
              }}
            />
          </VStack>
          <Button
            label={order === 'desc' ? t('library.order.newest') : t('library.order.oldest')}
            variant="secondary"
            onClick={() => setOrder((current) => (current === 'desc' ? 'asc' : 'desc'))}
          />
          <Button
            label={t('library.importRoot')}
            variant="secondary"
            icon={<StudioIcon name="folder" />}
            isDisabled={roots.length === 0}
            onClick={() => setImportOpen(true)}
          />
        </HStack>
      </Card>

      <HStack justify="between" vAlign="center" wrap="wrap">
        <HStack gap={2} vAlign="center">
          <CheckboxInput
            label={t('library.selectAll')}
            isLabelHidden
            value={allSelected ? true : someSelected ? 'indeterminate' : false}
            onChange={toggleAll}
            isDisabled={items.length === 0}
          />
          <Text type="supporting" color="secondary">
            {selected.size > 0
              ? t('library.selected', { count: selected.size })
              : t('library.shown', { count: items.length })}
            {assetsQuery.data ? ` · ${t('library.total', { count: assetsQuery.data.total })}` : ''}
          </Text>
        </HStack>
        <HStack gap={2} vAlign="center">
          {selected.size > 0 && (
            <Button
              label={t('library.clearSelection')}
              variant="ghost"
              size="sm"
              onClick={() => setSelected(new Set())}
            />
          )}
          <Badge variant="neutral" label={t('library.batchPending')} />
        </HStack>
      </HStack>

      {assetsQuery.isPending ? (
        <Grid columns={{ minWidth: 180, max: 6 }} gap={3}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
            <Card key={index} padding={0}>
              <Skeleton height={220} index={index} />
            </Card>
          ))}
        </Grid>
      ) : assetsQuery.isError ? (
        <Banner
          status="error"
          title={t('library.error.title')}
          description={t('library.error.description')}
          endContent={
            <Button
              label={t('common.retry')}
              variant="secondary"
              onClick={() => void assetsQuery.refetch()}
            />
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={deferredSearch ? t('library.empty.searchTitle') : t('library.empty.title')}
          description={
            deferredSearch ? t('library.empty.searchDescription') : t('library.empty.description')
          }
          headingLevel={2}
          actions={
            deferredSearch ? (
              <Button
                label={t('library.empty.clearSearch')}
                variant="secondary"
                onClick={() => setSearch('')}
              />
            ) : undefined
          }
        />
      ) : (
        <Grid columns={{ minWidth: 180, max: 6 }} gap={3}>
          {items.map((asset, index) => (
            <PhotoCard
              key={asset.id}
              asset={asset}
              isSelected={selected.has(asset.id)}
              onSelect={(checked) => toggleSelected(asset.id, checked)}
              onOpen={() => setLightboxIndex(index)}
            />
          ))}
        </Grid>
      )}

      {assetsQuery.data?.hasMore && (
        <HStack justify="center">
          <Button
            label={t('library.loadMore')}
            variant="secondary"
            isLoading={assetsQuery.isFetching}
            onClick={() => setLimit((current) => current + 40)}
          />
        </HStack>
      )}

      <Lightbox
        isOpen={lightboxIndex !== null}
        onOpenChange={(open) => {
          if (!open) setLightboxIndex(null);
        }}
        media={media}
        index={lightboxIndex ?? 0}
        onIndexChange={(index) => setLightboxIndex(index)}
        hasZoom
      />

      <RootImportDialog
        roots={roots}
        isOpen={importOpen}
        onOpenChange={setImportOpen}
        onImported={(text) => setMessage({ status: 'success', title: text })}
      />
    </VStack>
  );
}
