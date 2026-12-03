'use client';

import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import { ApiError } from '@/lib/api/client';
import type { MessageKey } from '@/lib/i18n/translate';
import { VIDEO_ACCEPT } from '@/lib/video/extensions';
import type { VideoSummary } from '@/lib/video/types';

import { BatchPanel, FolderBatchDialog } from './batch-panel';
import {
  useAnalyzeVideo,
  useCancelVideo,
  useStartVideoBatch,
  useUploadVideo,
  useVideos,
} from './hooks';
import { VideoExtractDialog } from './video-extract-dialog';

const MAX_VIDEO_MB = 2048;

function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function statusVariant(status: VideoSummary['analysisStatus']) {
  if (status === 'succeeded') return 'success' as const;
  if (status === 'failed') return 'error' as const;
  if (status === 'running' || status === 'queued') return 'info' as const;
  return 'neutral' as const;
}

function VideoCard({
  video,
  isSelected,
  onSelect,
  onExtract,
}: {
  video: VideoSummary;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  onExtract: () => void;
}) {
  const { t } = useI18n();
  const analyze = useAnalyzeVideo();
  const cancel = useCancelVideo();
  const isRunning = video.analysisStatus === 'queued' || video.analysisStatus === 'running';

  return (
    <Card padding={3} elevation="low">
      <VStack gap={3}>
        <HStack justify="between" vAlign="center" gap={2}>
          <CheckboxInput
            label={t('videos.batch.select')}
            isLabelHidden
            size="sm"
            value={isSelected}
            onChange={onSelect}
          />
          <Badge
            variant={statusVariant(video.analysisStatus)}
            label={t(`videos.status.${video.analysisStatus}` as const)}
          />
        </HStack>
        <AspectRatio ratio={16 / 9} fit="cover">
          <img src={video.posterUrl} alt="" loading="lazy" />
        </AspectRatio>
        <VStack gap={1}>
          <Text weight="semibold" maxLines={1}>
            {video.filename}
          </Text>
          <HStack gap={2} wrap="wrap">
            <Badge variant="neutral" label={formatTime(video.durationMs)} />
            <Badge variant="neutral" label={`${video.widthPx ?? '?'} × ${video.heightPx ?? '?'}`} />
            {video.hasAudio && <Badge variant="neutral" label="AAC" />}
          </HStack>
        </VStack>

        {isRunning && (
          <VStack gap={1}>
            <ProgressBar label={t('videos.card.analyzing')} value={video.analysisProgress} />
            <Text type="supporting" color="secondary">
              {video.analysisStage ? t(`videos.stage.${video.analysisStage}` as MessageKey) : ''}
            </Text>
          </VStack>
        )}

        {video.analysisStatus === 'failed' && video.analysisError && (
          <Text type="supporting" color="secondary" maxLines={2}>
            {video.analysisError}
          </Text>
        )}

        <HStack gap={2} wrap="wrap">
          {isRunning ? (
            <Button
              label={t('videos.card.cancel')}
              variant="secondary"
              size="sm"
              isLoading={cancel.isPending}
              onClick={() => cancel.mutate(video.id)}
            />
          ) : video.analysisStatus === 'succeeded' ? (
            <Button
              label={t('videos.card.extract')}
              variant="primary"
              size="sm"
              icon={<StudioIcon name="images" />}
              onClick={onExtract}
            />
          ) : (
            <Button
              label={
                video.analysisStatus === 'failed'
                  ? t('videos.card.retry')
                  : t('videos.card.analyze')
              }
              variant="primary"
              size="sm"
              icon={<StudioIcon name="sparkles" />}
              isLoading={analyze.isPending}
              onClick={() => analyze.mutate(video.id)}
            />
          )}
        </HStack>
      </VStack>
    </Card>
  );
}

export function VideosWorkspace() {
  const { t } = useI18n();
  const videosQuery = useVideos();
  const uploadVideo = useUploadVideo();
  const startBatch = useStartVideoBatch();
  const [files, setFiles] = useState<File[] | null>(null);
  const [message, setMessage] = useState<{
    status: 'success' | 'error';
    title: string;
    description?: string;
  } | null>(null);
  const [activeVideo, setActiveVideo] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchId, setBatchId] = useState<string | null>(null);
  const [folderOpen, setFolderOpen] = useState(false);

  const items = videosQuery.data?.items ?? [];
  const selectedIds = items.filter((video) => selected.has(video.id)).map((video) => video.id);
  const selectedCount = selectedIds.length;
  const allSelected = items.length > 0 && selectedCount === items.length;
  const someSelected = selectedCount > 0;

  function toggleSelected(id: string, checked: boolean): void {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleAll(checked: boolean): void {
    setSelected(checked ? new Set(items.map((video) => video.id)) : new Set());
  }

  async function upload(): Promise<void> {
    if (!files?.length) return;
    setMessage(null);
    let uploaded = 0;
    const errors: string[] = [];
    for (const file of files) {
      try {
        const result = await uploadVideo.mutateAsync(file);
        if (!result.duplicate) uploaded += 1;
      } catch (error) {
        errors.push(error instanceof ApiError ? error.message : file.name);
      }
    }
    setFiles(null);
    if (errors.length > 0) {
      setMessage({
        status: 'error',
        title: t('videos.error.title'),
        description: errors.slice(0, 2).join(' '),
      });
    } else {
      setMessage({
        status: 'success',
        title: t('videos.upload.button', { count: uploaded }),
      });
    }
  }

  async function startSelectedBatch(): Promise<void> {
    if (selectedIds.length === 0) {
      setMessage({ status: 'error', title: t('videos.batch.noSelection') });
      return;
    }
    setMessage(null);
    try {
      const result = await startBatch.mutateAsync({ videoIds: selectedIds });
      setSelected(new Set());
      setBatchId(result.batch.id);
    } catch (error) {
      setMessage({
        status: 'error',
        title: t('videos.batch.error'),
        description: error instanceof ApiError ? error.message : undefined,
      });
    }
  }

  return (
    <VStack gap={6}>
      <Card padding={4}>
        <VStack gap={4}>
          <FileInput
            label={t('videos.upload.title')}
            description={t('videos.upload.description', { mb: MAX_VIDEO_MB })}
            value={files}
            onChange={(value) => {
              const next = value ? (Array.isArray(value) ? value : [value]) : null;
              setFiles(next);
            }}
            accept={VIDEO_ACCEPT}
            isMultiple
            maxFiles={10}
            maxSize={MAX_VIDEO_MB * 1024 * 1024}
          />
          <HStack justify="end">
            <Button
              label={
                files?.length === 1
                  ? t('videos.upload.buttonOne')
                  : t('videos.upload.button', { count: files?.length ?? 0 })
              }
              variant="primary"
              isDisabled={!files?.length || uploadVideo.isPending}
              isLoading={uploadVideo.isPending}
              onClick={() => void upload()}
            />
          </HStack>
        </VStack>
      </Card>

      <Card padding={4}>
        <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
          <VStack gap={1}>
            <Text weight="semibold" as="h2">
              {t('videos.batch.folderTitle')}
            </Text>
            <Text type="supporting" color="secondary">
              {t('videos.batch.folderDescription')}
            </Text>
          </VStack>
          <Button
            label={t('videos.batch.startFolder')}
            variant="secondary"
            icon={<StudioIcon name="folder" />}
            onClick={() => setFolderOpen(true)}
          />
        </HStack>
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

      <BatchPanel selectedBatchId={batchId} onSelectBatch={setBatchId} />

      {items.length > 0 && (
        <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
          <HStack gap={2} vAlign="center">
            <CheckboxInput
              label={t('videos.batch.selectAll')}
              isLabelHidden
              value={allSelected ? true : someSelected ? 'indeterminate' : false}
              onChange={toggleAll}
              isDisabled={items.length === 0}
            />
            <Text type="supporting" color="secondary">
              {t('videos.batch.selected', { count: selectedCount })}
            </Text>
          </HStack>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button
              label={t('videos.batch.selectAll')}
              variant="ghost"
              size="sm"
              isDisabled={allSelected}
              onClick={() => toggleAll(true)}
            />
            <Button
              label={t('videos.batch.clear')}
              variant="ghost"
              size="sm"
              isDisabled={!someSelected}
              onClick={() => setSelected(new Set())}
            />
            <Button
              label={t('videos.batch.analyzeSelected', { count: selectedCount })}
              variant="primary"
              size="sm"
              isDisabled={selectedCount === 0}
              isLoading={startBatch.isPending}
              onClick={() => void startSelectedBatch()}
            />
          </HStack>
        </HStack>
      )}

      {videosQuery.isPending ? (
        <Grid columns={{ minWidth: 280, max: 3 }} gap={4}>
          {[0, 1, 2].map((index) => (
            <Card key={index} padding={3}>
              <Skeleton height={200} index={index} />
            </Card>
          ))}
        </Grid>
      ) : videosQuery.isError ? (
        <Banner
          status="error"
          title={t('videos.error.title')}
          description={t('videos.error.description')}
          endContent={
            <Button
              label={t('common.retry')}
              variant="secondary"
              onClick={() => void videosQuery.refetch()}
            />
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<StudioIcon name="video" size="lg" color="accent" />}
          title={t('videos.empty.title')}
          description={t('videos.empty.description')}
          headingLevel={2}
        />
      ) : (
        <Grid columns={{ minWidth: 300, max: 3 }} gap={4}>
          {items.map((video) => (
            <VideoCard
              key={video.id}
              video={video}
              isSelected={selected.has(video.id)}
              onSelect={(checked) => toggleSelected(video.id, checked)}
              onExtract={() => setActiveVideo(video.id)}
            />
          ))}
        </Grid>
      )}

      {activeVideo && (
        <VideoExtractDialog videoId={activeVideo} onClose={() => setActiveVideo(null)} />
      )}

      <FolderBatchDialog
        isOpen={folderOpen}
        onOpenChange={setFolderOpen}
        onStarted={(result) => {
          setSelected(new Set());
          setBatchId(result.batch.id);
        }}
      />
    </VStack>
  );
}
