'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { VStack } from '@astryxdesign/core/VStack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import type { DirectoryListing, FilesystemRootInfo } from '@/lib/api-types';
import { apiGet } from '@/lib/api/client';
import { ApiError } from '@/lib/api/client';
import { libraryApi } from '@/features/library/api';

function isVideoEntry(name: string): boolean {
  return /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(name);
}

function formatBytes(bytes: number | null, folderLabel: string): string {
  if (bytes === null) return folderLabel;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function RootImportDialog({
  roots,
  isOpen,
  onOpenChange,
  onImported,
}: {
  roots: FilesystemRootInfo[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (message: string) => void;
}) {
  const { t } = useI18n();
  const availableRoots = roots.filter((root) => root.available);
  const [rootId, setRootId] = useState(availableRoots[0]?.id ?? '');
  const [path, setPath] = useState('');
  const [importingPath, setImportingPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const entriesQuery = useQuery({
    queryKey: ['filesystem', 'entries', rootId, path],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        root: rootId,
        path,
        sort: 'name',
        order: 'asc',
        limit: '200',
      });
      return apiGet<DirectoryListing>(`/api/v1/filesystem/entries?${params.toString()}`, {
        signal,
      });
    },
    enabled: isOpen && Boolean(rootId),
  });

  const entries = entriesQuery.data?.entries ?? [];
  const segments = path.split('/').filter(Boolean);

  async function importEntry(entryPath: string) {
    setError(null);
    setImportingPath(entryPath);
    try {
      const result = await libraryApi.importFromRoot(rootId, entryPath);
      await queryClient.invalidateQueries({ queryKey: ['assets'] });
      await queryClient.invalidateQueries({ queryKey: ['videos'] });
      onImported(
        result.duplicate
          ? t('library.dialog.duplicate', { path: entryPath })
          : t('library.dialog.imported', { path: entryPath }),
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('library.dialog.importFailed'));
    } finally {
      setImportingPath(null);
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width={760}
      maxHeight="80dvh"
      padding={4}
      purpose="form"
    >
      <VStack gap={4}>
        <DialogHeader
          title={t('library.dialog.title')}
          subtitle={t('library.dialog.subtitle')}
          onOpenChange={onOpenChange}
        />

        {availableRoots.length === 0 ? (
          <Banner
            status="warning"
            title={t('library.dialog.noRootsTitle')}
            description={t('library.dialog.noRootsDescription')}
          />
        ) : (
          <>
            <VStack width={320}>
              <Selector
                label={t('library.dialog.photoRoot')}
                options={availableRoots.map((root) => ({
                  value: root.id,
                  label: root.label,
                  description: root.id,
                }))}
                value={rootId}
                onChange={(value) => {
                  if (value) {
                    setRootId(value);
                    setPath('');
                    setError(null);
                  }
                }}
              />
            </VStack>

            <HStack gap={1} wrap="wrap" vAlign="center">
              <Button
                label={t('common.root')}
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPath('');
                  setError(null);
                }}
              />
              {segments.map((segment, index) => {
                const target = segments.slice(0, index + 1).join('/');
                return (
                  <Button
                    key={target}
                    label={segment}
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setPath(target);
                      setError(null);
                    }}
                  />
                );
              })}
              {path && (
                <Button
                  label={t('common.up')}
                  variant="secondary"
                  size="sm"
                  icon={<Icon icon="chevronLeft" />}
                  onClick={() => {
                    const parent = segments.slice(0, -1).join('/');
                    setPath(parent);
                    setError(null);
                  }}
                />
              )}
            </HStack>

            {error && (
              <Banner status="error" title={t('library.dialog.importError')} description={error} />
            )}

            {entriesQuery.isPending ? (
              <Skeleton height={180} />
            ) : entriesQuery.isError ? (
              <Banner
                status="error"
                title={t('library.dialog.readError')}
                description={t('library.dialog.readErrorDescription')}
              />
            ) : entries.length === 0 ? (
              <EmptyState
                isCompact
                title={t('library.dialog.emptyTitle')}
                description={t('library.dialog.emptyDescription')}
              />
            ) : (
              <List hasDividers density="compact">
                {entries.map((entry) => (
                  <ListItem
                    key={entry.path}
                    label={entry.name}
                    description={
                      entry.kind === 'directory'
                        ? t('common.folder')
                        : isVideoEntry(entry.name)
                          ? t('common.video')
                          : formatBytes(entry.sizeBytes, t('common.folder'))
                    }
                    startContent={
                      <StudioIcon
                        name={
                          entry.kind === 'directory'
                            ? 'folder'
                            : isVideoEntry(entry.name)
                              ? 'video'
                              : 'images'
                        }
                        color="secondary"
                      />
                    }
                    endContent={
                      entry.kind === 'directory' ? (
                        <Button
                          label={t('common.open')}
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setPath(entry.path);
                            setError(null);
                          }}
                        />
                      ) : entry.isImage || isVideoEntry(entry.name) ? (
                        <Button
                          label={t('common.import')}
                          variant="secondary"
                          size="sm"
                          isLoading={importingPath === entry.path}
                          onClick={() => void importEntry(entry.path)}
                        />
                      ) : (
                        <Badge variant="neutral" label={t('common.notAnImage')} />
                      )
                    }
                  />
                ))}
              </List>
            )}
          </>
        )}
      </VStack>
    </Dialog>
  );
}
