'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import { ApiError } from '@/lib/api/client';
import type { MessageKey } from '@/lib/i18n/translate';
import type {
  VideoBatch,
  VideoBatchItemStatus,
  VideoBatchStartResponse,
  VideoBatchStatus,
} from '@/lib/video/batch-types';

import {
  useCancelVideoBatch,
  useFilesystemRoots,
  usePauseVideoBatch,
  useResumeVideoBatch,
  useRetryVideoBatch,
  useStartVideoBatch,
  useVideoBatch,
  useVideoBatches,
} from './hooks';

function batchStatusVariant(status: VideoBatchStatus): 'info' | 'success' | 'warning' | 'neutral' {
  if (status === 'running') return 'info';
  if (status === 'completed') return 'success';
  if (status === 'paused') return 'warning';
  return 'neutral';
}

function itemStatusVariant(
  status: VideoBatchItemStatus,
): 'info' | 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'succeeded') return 'success';
  if (status === 'failed') return 'error';
  if (status === 'running' || status === 'queued') return 'info';
  if (status === 'skipped') return 'warning';
  return 'neutral';
}

function processedCount(batch: VideoBatch): number {
  return Math.min(
    batch.total,
    batch.items.filter(
      (item) => item.status !== 'pending' && item.status !== 'queued' && item.status !== 'running',
    ).length,
  );
}

function formatBatchTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function BatchDetail({
  batch,
  onSelectBatch,
}: {
  batch: VideoBatch;
  onSelectBatch: (id: string) => void;
}) {
  const { t } = useI18n();
  const pause = usePauseVideoBatch();
  const resume = useResumeVideoBatch();
  const cancel = useCancelVideoBatch();
  const retry = useRetryVideoBatch();

  const current =
    batch.items.find((item) => item.videoId === batch.currentVideoId) ??
    batch.items.find((item) => item.status === 'running');
  const isRunning = batch.status === 'running';
  const processed = processedCount(batch);

  return (
    <VStack gap={3}>
      <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
        <HStack gap={2} vAlign="center">
          <Badge
            variant={batchStatusVariant(batch.status)}
            label={t(`videos.batch.status.${batch.status}` as MessageKey)}
          />
          <Text type="supporting" color="secondary">
            {t('videos.batch.progress', { completed: processed, total: batch.total })}
          </Text>
        </HStack>
        <HStack gap={2} wrap="wrap">
          {batch.canPause && isRunning && (
            <Button
              label={t('videos.batch.pause')}
              variant="secondary"
              size="sm"
              isLoading={pause.isPending}
              onClick={() => pause.mutate(batch.id)}
            />
          )}
          {batch.canResume && (
            <Button
              label={t('videos.batch.resume')}
              variant="secondary"
              size="sm"
              isLoading={resume.isPending}
              onClick={() => resume.mutate(batch.id)}
            />
          )}
          {batch.canCancel && (
            <Button
              label={t('videos.batch.cancel')}
              variant="destructive"
              size="sm"
              isLoading={cancel.isPending}
              onClick={() => cancel.mutate(batch.id)}
            />
          )}
          {batch.failed > 0 && (
            <Button
              label={t('videos.batch.retryFailed')}
              variant="secondary"
              size="sm"
              isLoading={retry.isPending}
              onClick={() =>
                retry.mutate(batch.id, {
                  onSuccess: (result) => onSelectBatch(result.batch.id),
                })
              }
            />
          )}
        </HStack>
      </HStack>

      <ProgressBar
        label={t('videos.batch.progress', { completed: processed, total: batch.total })}
        value={processed}
        max={Math.max(batch.total, 1)}
        variant={
          batch.status === 'completed'
            ? 'success'
            : batch.status === 'paused'
              ? 'accent'
              : batch.status === 'cancelled'
                ? 'neutral'
                : 'accent'
        }
        isLabelHidden
      />

      {current && (
        <Text type="supporting" color="secondary">
          {t('videos.batch.current', { name: current.filename })}
        </Text>
      )}

      {(isRunning || batch.status === 'paused') && (
        <Text type="supporting" color="secondary">
          {t('videos.batch.pauseHint')}
        </Text>
      )}

      {batch.items.length > 0 && (
        <VStack
          gap={0}
          isScrollable
          height={Math.min(260, Math.max(140, batch.items.length * 64 + 48))}
        >
          <List header={t('videos.batch.queue')} hasDividers density="compact">
            {batch.items.map((item) => (
              <ListItem
                key={item.videoId}
                label={item.filename}
                description={
                  item.error ??
                  (item.stage ? t(`videos.stage.${item.stage}` as MessageKey) : undefined)
                }
                startContent={<StudioIcon name="video" color="secondary" />}
                endContent={
                  <HStack gap={2} vAlign="center">
                    {item.status === 'running' && (
                      <Text type="supporting" color="secondary">
                        {item.progress}%
                      </Text>
                    )}
                    <Badge
                      variant={itemStatusVariant(item.status)}
                      label={t(`videos.batch.item.${item.status}` as MessageKey)}
                    />
                  </HStack>
                }
              />
            ))}
          </List>
        </VStack>
      )}
    </VStack>
  );
}

function BatchHistory({
  batches,
  selectedId,
  onSelect,
}: {
  batches: VideoBatch[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  if (batches.length === 0) return null;

  return (
    <VStack gap={2}>
      <Text weight="semibold">{t('videos.batch.history')}</Text>
      <List hasDividers density="compact">
        {batches.map((batch) => (
          <ListItem
            key={batch.id}
            label={formatBatchTime(batch.createdAt)}
            description={t('videos.batch.progress', {
              completed: processedCount(batch),
              total: batch.total,
            })}
            isSelected={batch.id === selectedId}
            onClick={() => onSelect(batch.id)}
            startContent={<StudioIcon name="layers" color="secondary" />}
            endContent={
              <HStack gap={2} vAlign="center">
                {batch.failed > 0 && <Badge variant="error" label={String(batch.failed)} />}
                <Badge
                  variant={batchStatusVariant(batch.status)}
                  label={t(`videos.batch.status.${batch.status}` as MessageKey)}
                />
                <StudioIcon name="chevronRight" color="secondary" />
              </HStack>
            }
          />
        ))}
      </List>
    </VStack>
  );
}

export function BatchPanel({
  selectedBatchId,
  onSelectBatch,
}: {
  selectedBatchId: string | null;
  onSelectBatch: (id: string) => void;
}) {
  const { t } = useI18n();
  const listQuery = useVideoBatches();
  const batches = listQuery.data?.items ?? [];
  const fallback = batches.find((batch) => batch.status === 'running') ?? batches[0];
  const batchId = selectedBatchId ?? fallback?.id ?? null;
  const detailQuery = useVideoBatch(batchId);
  const batch =
    detailQuery.data?.batch ?? batches.find((candidate) => candidate.id === batchId) ?? null;

  return (
    <Card padding={4}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Text weight="semibold" as="h2">
            {t('videos.batch.title')}
          </Text>
          <Text type="supporting" color="secondary">
            {t('videos.batch.description')}
          </Text>
        </VStack>

        {listQuery.isPending && !batch ? (
          <Skeleton height={120} />
        ) : listQuery.isError && !batch ? (
          <Banner
            status="error"
            title={t('videos.batch.error')}
            endContent={
              <Button
                label={t('common.retry')}
                variant="secondary"
                size="sm"
                onClick={() => void listQuery.refetch()}
              />
            }
          />
        ) : batch ? (
          <BatchDetail batch={batch} onSelectBatch={onSelectBatch} />
        ) : (
          <EmptyState isCompact title={t('videos.batch.empty')} />
        )}

        <BatchHistory batches={batches} selectedId={batch?.id ?? null} onSelect={onSelectBatch} />
      </VStack>
    </Card>
  );
}

export function FolderBatchDialog({
  isOpen,
  onOpenChange,
  onStarted,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: (result: VideoBatchStartResponse) => void;
}) {
  const { t } = useI18n();
  const rootsQuery = useFilesystemRoots();
  const startBatch = useStartVideoBatch();
  const availableRoots = (rootsQuery.data ?? []).filter((root) => root.available);

  const [rootId, setRootId] = useState('');
  const [path, setPath] = useState('');
  const [recursive, setRecursive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<VideoBatchStartResponse | null>(null);

  const effectiveRootId =
    rootId && availableRoots.some((root) => root.id === rootId)
      ? rootId
      : (availableRoots[0]?.id ?? '');
  const trimmedPath = path.trim().replace(/^\/+/, '').replace(/\/+$/, '');

  function handleOpenChange(open: boolean): void {
    if (!open) {
      setError(null);
      setSummary(null);
    }
    onOpenChange(open);
  }

  async function startFolderBatch(): Promise<void> {
    setError(null);
    setSummary(null);
    if (!effectiveRootId || !trimmedPath) {
      setError(t('videos.batch.folderRequired'));
      return;
    }
    try {
      const result = await startBatch.mutateAsync({
        rootId: effectiveRootId,
        path: trimmedPath,
        recursive,
      });
      setSummary(result);
      onStarted(result);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('videos.batch.error'));
    }
  }

  return (
    <Dialog isOpen={isOpen} onOpenChange={handleOpenChange} width={560} padding={4} purpose="form">
      <VStack gap={4}>
        <DialogHeader
          title={t('videos.batch.folderTitle')}
          subtitle={t('videos.batch.folderDescription')}
          onOpenChange={handleOpenChange}
        />

        {rootsQuery.isError ? (
          <Banner
            status="error"
            title={t('videos.batch.error')}
            endContent={
              <Button
                label={t('common.retry')}
                variant="secondary"
                size="sm"
                onClick={() => void rootsQuery.refetch()}
              />
            }
          />
        ) : rootsQuery.isPending ? (
          <Skeleton height={92} />
        ) : availableRoots.length === 0 ? (
          <Banner
            status="warning"
            title={t('library.dialog.noRootsTitle')}
            description={t('library.dialog.noRootsDescription')}
          />
        ) : (
          <>
            <Selector
              label={t('videos.batch.root')}
              placeholder={t('videos.batch.rootPlaceholder')}
              options={availableRoots.map((root) => ({
                value: root.id,
                label: root.label,
                description: root.id,
              }))}
              value={effectiveRootId}
              onChange={(value) => {
                if (value) {
                  setRootId(value);
                  setError(null);
                }
              }}
            />

            <TextInput
              label={t('videos.batch.path')}
              placeholder={t('videos.batch.pathPlaceholder')}
              value={path}
              onChange={(value) => {
                setPath(value);
                setError(null);
              }}
              status={
                error && !trimmedPath
                  ? { type: 'error', message: t('videos.batch.folderRequired') }
                  : undefined
              }
            />

            <CheckboxInput
              label={t('videos.batch.recursive')}
              value={recursive}
              onChange={setRecursive}
            />

            {error && <Banner status="error" title={t('videos.batch.error')} description={error} />}

            {startBatch.isPending && <Banner status="info" title={t('videos.batch.scanning')} />}

            {summary && (
              <Banner
                status="success"
                title={t('videos.batch.folderTitle')}
                description={t('videos.batch.summary', {
                  imported: summary.imported,
                  duplicates: summary.duplicates,
                  skipped: summary.skipped,
                })}
              />
            )}

            <HStack justify="end" gap={2}>
              <Button
                label={t('common.close')}
                variant="ghost"
                onClick={() => handleOpenChange(false)}
              />
              <Button
                label={
                  startBatch.isPending ? t('videos.batch.scanning') : t('videos.batch.startFolder')
                }
                variant="primary"
                icon={<StudioIcon name="folder" />}
                isLoading={startBatch.isPending}
                onClick={() => void startFolderBatch()}
              />
            </HStack>
          </>
        )}
      </VStack>
    </Dialog>
  );
}
