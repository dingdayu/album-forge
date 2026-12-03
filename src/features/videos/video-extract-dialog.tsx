'use client';

import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import { albumsApi } from '@/features/albums/api';
import { useAlbums } from '@/features/albums/hooks';
import { ApiError } from '@/lib/api/client';
import type { MessageKey } from '@/lib/i18n/translate';
import type { VideoCandidate, VideoDetail } from '@/lib/video/types';

import { useAnalyzeVideo, useCancelVideo, useExtractFrames, useVideo } from './hooks';
import {
  STORY_LAYOUTS,
  STORY_LAYOUT_SLOTS,
  storyFrames,
  storyTexts,
  type StoryLayout,
} from './story-layout';

const REASON_KEYS: Record<string, string> = {
  sharp: 'videos.reason.sharp',
  'well exposed': 'videos.reason.wellExposed',
  colourful: 'videos.reason.colourful',
  'scene representative': 'videos.reason.sceneRepresentative',
  'audio peak': 'videos.reason.audioPeak',
};

function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function StoryPreview({
  candidates,
  layout,
}: {
  candidates: readonly VideoCandidate[];
  layout: StoryLayout;
}) {
  const frames = storyFrames(
    layout,
    candidates.map((candidate) => candidate.id),
  );
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" style={{ width: '100%', height: '100%' }}>
      <rect x={0} y={0} width={100} height={100} fill="var(--color-background-card)" />
      {frames.map((frame, index) => (
        <rect
          key={index}
          x={frame.x * 100}
          y={frame.y * 100}
          width={frame.width * 100}
          height={frame.height * 100}
          fill="var(--color-accent-muted)"
          stroke="var(--color-accent)"
          strokeWidth={0.5}
        />
      ))}
    </svg>
  );
}

export function VideoExtractDialog({ videoId, onClose }: { videoId: string; onClose: () => void }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const videoQuery = useVideo(videoId);
  const analyze = useAnalyzeVideo();
  const cancel = useCancelVideo();
  const extractFrames = useExtractFrames();
  const albumsQuery = useAlbums({ limit: 100, offset: 0 });

  const [selected, setSelected] = useState<string[]>([]);
  const [layout, setLayout] = useState<StoryLayout>('six');
  const [albumId, setAlbumId] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [message, setMessage] = useState<{
    status: 'success' | 'error';
    title: string;
    description?: string;
  } | null>(null);
  const [createdAlbum, setCreatedAlbum] = useState<string | null>(null);

  const video: VideoDetail | undefined = videoQuery.data?.video;
  const candidates = useMemo(
    () =>
      (video?.analysisResult?.candidates ?? []).toSorted(
        (left, right) => left.timestampMs - right.timestampMs,
      ),
    [video],
  );
  const selectedCandidates = candidates.filter((candidate) => selected.includes(candidate.id));
  const isRunning = video?.analysisStatus === 'queued' || video?.analysisStatus === 'running';
  const canAct = video?.analysisStatus === 'succeeded' && selectedCandidates.length >= 2;
  const albumOptions = (albumsQuery.data?.items ?? []).map((album) => ({
    value: album.id,
    label: album.name,
    description: `${Math.round(album.pageWidthMm)} × ${Math.round(album.pageHeightMm)} mm`,
  }));

  function toggle(candidateId: string, checked: boolean): void {
    setSelected((current) =>
      checked ? [...current, candidateId] : current.filter((id) => id !== candidateId),
    );
    setMessage(null);
    setCreatedAlbum(null);
  }

  function autoPick(): void {
    const top = candidates
      .toSorted((left, right) => right.score - left.score)
      .slice(0, STORY_LAYOUT_SLOTS[layout])
      .map((candidate) => candidate.id);
    setSelected(top);
  }

  async function addToLibrary(): Promise<void> {
    if (!canAct) return;
    setMessage(null);
    try {
      const result = await extractFrames.mutateAsync({
        id: videoId,
        timestampsMs: selectedCandidates.map((candidate) => candidate.timestampMs),
      });
      setMessage({
        status: 'success',
        title: t('videos.dialog.successLibrary', { count: result.assets.length }),
      });
    } catch (error) {
      setMessage({
        status: 'error',
        title: t('videos.dialog.error'),
        description: error instanceof ApiError ? error.message : undefined,
      });
    }
  }

  async function createPage(): Promise<void> {
    if (!canAct) return;
    if (!albumId) {
      setMessage({ status: 'error', title: t('videos.dialog.noAlbum') });
      return;
    }
    setIsCreating(true);
    setMessage(null);
    try {
      const extraction = await extractFrames.mutateAsync({
        id: videoId,
        timestampsMs: selectedCandidates.map((candidate) => candidate.timestampMs),
      });
      const page = await albumsApi.addPage(albumId, {});
      const assetIds = extraction.assets.map((asset) => asset.id);
      await albumsApi.updatePage(albumId, page.page.id, {
        frames: storyFrames(layout, assetIds),
        texts: storyTexts(layout, selectedCandidates, {
          title: video.filename.replace(/\.[^.]+$/, ''),
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['album', albumId] });
      await queryClient.invalidateQueries({ queryKey: ['albums'] });
      setCreatedAlbum(albumId);
      setMessage({ status: 'success', title: t('videos.dialog.successPage') });
    } catch (error) {
      setMessage({
        status: 'error',
        title: t('videos.dialog.error'),
        description: error instanceof ApiError ? error.message : undefined,
      });
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => !open && onClose()}
      width={1280}
      maxHeight="92dvh"
      padding={4}
    >
      <VStack gap={4}>
        <DialogHeader
          title={t('videos.dialog.title')}
          subtitle={t('videos.dialog.subtitle')}
          onOpenChange={(open) => !open && onClose()}
        />

        {videoQuery.isPending ? (
          <Skeleton height={420} />
        ) : videoQuery.isError || !video ? (
          <Banner
            status="error"
            title={t('videos.dialog.error')}
            description={
              videoQuery.error instanceof ApiError ? videoQuery.error.message : undefined
            }
          />
        ) : (
          <>
            {message && (
              <Banner
                status={message.status}
                title={message.title}
                description={message.description}
                isDismissable
                onDismiss={() => setMessage(null)}
              />
            )}
            {createdAlbum && (
              <Button
                label={t('videos.dialog.openPage')}
                href={`/albums/${createdAlbum}`}
                variant="secondary"
                width="fit-content"
              />
            )}

            <HStack gap={4} align="start" wrap="wrap">
              <VStack gap={2} width={620} maxWidth="100%">
                <Card padding={0}>
                  {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
                  <video
                    src={video.streamUrl}
                    poster={video.posterUrl}
                    controls
                    preload="metadata"
                    style={{ width: '100%', display: 'block', background: '#111' }}
                  />
                </Card>
                <HStack gap={2} wrap="wrap" vAlign="center">
                  <Badge variant="neutral" label={formatTime(video.durationMs)} />
                  <Badge
                    variant="neutral"
                    label={`${video.widthPx ?? '?'} × ${video.heightPx ?? '?'}`}
                  />
                  <Badge
                    variant={
                      video.analysisStatus === 'succeeded'
                        ? 'success'
                        : video.analysisStatus === 'failed'
                          ? 'error'
                          : 'info'
                    }
                    label={t(`videos.status.${video.analysisStatus}` as const)}
                  />
                </HStack>

                {isRunning && (
                  <VStack gap={2}>
                    <ProgressBar
                      label={t('videos.dialog.analyzing', {
                        progress: video.analysisProgress,
                      })}
                      value={video.analysisProgress}
                    />
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text type="supporting" color="secondary">
                        {video.analysisStage
                          ? t(`videos.stage.${video.analysisStage}` as MessageKey)
                          : ''}
                      </Text>
                      <Button
                        label={t('videos.dialog.cancelAnalysis')}
                        variant="ghost"
                        size="sm"
                        onClick={() => cancel.mutate(videoId)}
                      />
                    </HStack>
                  </VStack>
                )}

                {!isRunning && video.analysisStatus !== 'succeeded' && (
                  <Button
                    label={
                      video.analysisStatus === 'failed'
                        ? t('videos.card.retry')
                        : t('videos.dialog.analyze')
                    }
                    variant="primary"
                    icon={<StudioIcon name="video" />}
                    isLoading={analyze.isPending}
                    onClick={() => analyze.mutate(videoId)}
                  />
                )}
              </VStack>

              <VStack gap={3} width={520} maxWidth="100%" isScrollable height="44dvh">
                {video.analysisStatus !== 'succeeded' ? (
                  <Banner
                    status="info"
                    title={t('videos.dialog.analyze')}
                    description={t('videos.dialog.subtitle')}
                  />
                ) : (
                  <>
                    <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
                      <Text weight="semibold">
                        {t('videos.dialog.candidates', { count: candidates.length })}
                      </Text>
                      <HStack gap={1} wrap="wrap">
                        <Badge
                          variant="neutral"
                          label={t('videos.dialog.selected', {
                            count: selectedCandidates.length,
                          })}
                        />
                        <Button label="Auto-pick" variant="ghost" size="sm" onClick={autoPick} />
                      </HStack>
                    </HStack>
                    <Text type="supporting" color="secondary">
                      {t('videos.dialog.selectHint')}
                    </Text>
                    <Grid columns={{ minWidth: 140, max: 3 }} gap={2}>
                      {candidates.map((candidate) => {
                        const isSelected = selected.includes(candidate.id);
                        return (
                          <Card
                            key={candidate.id}
                            padding={1}
                            elevation="low"
                            variant={isSelected ? 'muted' : 'default'}
                          >
                            <VStack gap={1}>
                              <AspectRatio ratio={16 / 9} fit="cover">
                                <img src={candidate.thumbnailUrl} alt="" loading="lazy" />
                              </AspectRatio>
                              <HStack justify="between" vAlign="center" gap={1}>
                                <Text type="supporting">{formatTime(candidate.timestampMs)}</Text>
                                <CheckboxInput
                                  label={t('videos.dialog.selectFrame', {
                                    time: formatTime(candidate.timestampMs),
                                  })}
                                  isLabelHidden
                                  value={isSelected}
                                  onChange={(checked) => toggle(candidate.id, checked)}
                                />
                              </HStack>
                              <HStack gap={1} wrap="wrap">
                                <Badge
                                  variant="neutral"
                                  label={String(Math.round(candidate.score * 100))}
                                />
                                {candidate.reasons.slice(0, 2).map((reason) => (
                                  <Badge
                                    key={reason}
                                    variant="neutral"
                                    label={t(
                                      (REASON_KEYS[reason] ??
                                        'videos.reason.sceneRepresentative') as MessageKey,
                                    )}
                                  />
                                ))}
                              </HStack>
                            </VStack>
                          </Card>
                        );
                      })}
                    </Grid>
                  </>
                )}
              </VStack>
            </HStack>

            {video.analysisStatus === 'succeeded' && (
              <Card padding={3}>
                <HStack gap={4} align="start" wrap="wrap">
                  <VStack gap={2} width={120}>
                    <Card padding={1}>
                      <AspectRatio ratio={0.72}>
                        <StoryPreview candidates={selectedCandidates} layout={layout} />
                      </AspectRatio>
                    </Card>
                  </VStack>
                  <VStack gap={2} width={260}>
                    <Selector
                      label={t('videos.dialog.layout')}
                      options={STORY_LAYOUTS.map((value) => ({
                        value,
                        label: t(`videos.dialog.layout.${value}` as const),
                      }))}
                      value={layout}
                      onChange={(value) => {
                        if (value) setLayout(value as StoryLayout);
                      }}
                    />
                    <Text type="supporting" color="secondary">
                      {t('videos.dialog.selected', { count: selectedCandidates.length })}
                    </Text>
                  </VStack>
                  <VStack gap={2} width={420} maxWidth="100%">
                    <Selector
                      label={t('videos.dialog.album')}
                      options={albumOptions}
                      value={albumId}
                      onChange={(value) => setAlbumId(value ?? '')}
                      placeholder={t('videos.dialog.albumPlaceholder')}
                      isDisabled={albumsQuery.isPending}
                    />
                    <HStack gap={2} wrap="wrap">
                      <Button
                        label={t('videos.dialog.addToLibrary')}
                        variant="secondary"
                        isLoading={extractFrames.isPending}
                        isDisabled={!canAct}
                        onClick={() => void addToLibrary()}
                      />
                      <Button
                        label={
                          isCreating ? t('videos.dialog.creating') : t('videos.dialog.createPage')
                        }
                        variant="primary"
                        isLoading={isCreating}
                        isDisabled={!canAct || !albumId}
                        onClick={() => void createPage()}
                      />
                    </HStack>
                    {!canAct && (
                      <Text type="supporting" color="secondary">
                        {selectedCandidates.length < 2 ? t('videos.dialog.noSelection') : ''}
                      </Text>
                    )}
                  </VStack>
                </HStack>
              </Card>
            )}
          </>
        )}

        <HStack justify="end">
          <Button label={t('videos.dialog.close')} variant="secondary" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
