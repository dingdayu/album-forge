'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import { albumsApi } from '@/features/albums/api';
import {
  useCancelExportJob,
  useCreateExportJob,
  useExportJob,
  useExportJobs,
  useRetryExportJob,
} from '@/features/albums/hooks';
import { ApiError } from '@/lib/api/client';
import type { PhotoExportOrientation, PhotoExportSize } from '@/lib/export/photo-types';
import type { ExportJobStatus, ExportJobSummary } from '@/lib/export/job-types';
import type { ExportIssue } from '@/lib/export/types';
import type { MessageKey } from '@/lib/i18n/translate';

const JOB_STATUS_LABELS = {
  queued: 'designer.export.job.status.queued',
  running: 'designer.export.job.status.running',
  succeeded: 'designer.export.job.status.succeeded',
  failed: 'designer.export.job.status.failed',
  cancelled: 'designer.export.job.status.cancelled',
} as const satisfies Record<ExportJobStatus, MessageKey>;

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function issueDetail(issue: ExportIssue): string {
  if (typeof issue.details?.effectiveDpi === 'number') {
    return `${issue.details.effectiveDpi} DPI`;
  }
  return '';
}

function isActiveJob(status: ExportJobStatus): boolean {
  return status === 'queued' || status === 'running';
}

function jobStatusVariant(
  status: ExportJobStatus,
): 'neutral' | 'info' | 'success' | 'warning' | 'error' {
  if (status === 'running') return 'info';
  if (status === 'succeeded') return 'success';
  if (status === 'failed') return 'error';
  if (status === 'cancelled') return 'warning';
  return 'neutral';
}

function jobProgressVariant(
  status: ExportJobStatus,
): 'neutral' | 'accent' | 'success' | 'warning' | 'error' {
  if (status === 'running') return 'accent';
  if (status === 'succeeded') return 'success';
  if (status === 'failed') return 'error';
  if (status === 'cancelled') return 'warning';
  return 'neutral';
}

function formatJobTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function downloadJob(job: ExportJobSummary): void {
  const anchor = document.createElement('a');
  anchor.href = job.downloadUrl ?? albumsApi.exportDownloadUrl(job.id);
  anchor.download = job.settings.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function ExportDialog({
  albumId,
  currentPageId,
  onClose,
}: {
  albumId: string;
  currentPageId: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [dpi, setDpi] = useState(300);
  const [cropMarks, setCropMarks] = useState(true);
  const [registrationMarks, setRegistrationMarks] = useState(false);
  const [colorBars, setColorBars] = useState(false);
  const [includeSlug, setIncludeSlug] = useState(false);
  const [bleedArtwork, setBleedArtwork] = useState(true);
  const [colorSpace, setColorSpace] = useState<'srgb' | 'cmyk'>('srgb');
  const [photoSize, setPhotoSize] = useState<PhotoExportSize>('4cun');
  const [photoOrientation, setPhotoOrientation] = useState<PhotoExportOrientation>('auto');
  const [isExportingPhotos, setIsExportingPhotos] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoResult, setPhotoResult] = useState<{ photos: number } | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const validation = useQuery({
    queryKey: ['album-validation', albumId],
    queryFn: ({ signal }) => albumsApi.validate(albumId, signal),
    staleTime: 0,
  });

  const jobsQuery = useExportJobs(albumId);
  const jobs = jobsQuery.data?.items ?? [];
  const activeJobId = selectedJobId ?? jobs[0]?.id ?? null;
  const jobQuery = useExportJob(activeJobId);
  const selectedJob = jobQuery.data?.job ?? jobs.find((job) => job.id === activeJobId) ?? null;

  const startJob = useCreateExportJob(albumId);
  const cancelJob = useCancelExportJob(albumId);
  const retryJob = useRetryExportJob(albumId);
  const jobActionError = startJob.error ?? cancelJob.error ?? retryJob.error ?? null;

  const result = validation.data;
  const hasErrors = (result?.summary.errors ?? 0) > 0;
  const hasPages = (result?.pages.length ?? 0) > 0;

  async function downloadPdf(): Promise<void> {
    setIsExporting(true);
    setExportError(null);
    try {
      const exportResult = await albumsApi.exportPdf(albumId, {
        dpi,
        cropMarks,
        registrationMarks,
        colorBars,
        includeSlug,
        bleedArtwork,
        colorSpace,
      });
      saveBlob(exportResult.blob, exportResult.filename);
    } catch (error) {
      setExportError(error instanceof ApiError ? error.message : t('designer.export.error'));
    } finally {
      setIsExporting(false);
    }
  }

  async function downloadPhotos(): Promise<void> {
    setIsExportingPhotos(true);
    setPhotoError(null);
    setPhotoResult(null);
    try {
      const exportResult = await albumsApi.exportPhotos(albumId, {
        size: photoSize,
        orientation: photoOrientation,
        dpi,
      });
      saveBlob(exportResult.blob, exportResult.filename);
      setPhotoResult({ photos: exportResult.photos });
    } catch (error) {
      setPhotoError(error instanceof ApiError ? error.message : t('designer.export.photos.error'));
    } finally {
      setIsExportingPhotos(false);
    }
  }

  function downloadPage(): void {
    if (!currentPageId) return;
    const url = albumsApi.pageRenderUrl(albumId, currentPageId, dpi);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `album-page-${dpi}dpi.jpg`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  function startBackgroundExport(): void {
    clearJobErrors();
    startJob.mutate(
      { dpi, cropMarks, registrationMarks, colorBars, includeSlug, bleedArtwork, colorSpace },
      { onSuccess: (response) => setSelectedJobId(response.job.id) },
    );
  }

  function startPhotoExport(): void {
    clearJobErrors();
    startJob.mutate(
      { format: 'images', size: photoSize, orientation: photoOrientation, dpi },
      { onSuccess: (response) => setSelectedJobId(response.job.id) },
    );
  }

  function cancelExport(jobId: string): void {
    clearJobErrors();
    cancelJob.mutate(jobId);
  }

  function retryExport(jobId: string): void {
    clearJobErrors();
    retryJob.mutate(jobId, {
      onSuccess: (response) => setSelectedJobId(response.job.id),
    });
  }

  function clearJobErrors(): void {
    startJob.reset();
    cancelJob.reset();
    retryJob.reset();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => !open && onClose()}
      width={780}
      maxHeight="88dvh"
      padding={4}
    >
      <Layout
        header={
          <DialogHeader
            title={t('designer.export.title')}
            subtitle={t('designer.export.subtitle')}
            onOpenChange={(open) => !open && onClose()}
          />
        }
        content={
          validation.isPending ? (
            <LayoutContent>
              <Skeleton height={220} />
            </LayoutContent>
          ) : validation.isError || !result ? (
            <LayoutContent>
              <Banner
                status="error"
                title={t('designer.export.error')}
                description={
                  validation.error instanceof ApiError
                    ? validation.error.message
                    : t('designer.export.error')
                }
                endContent={
                  <Button
                    label={t('common.retry')}
                    variant="ghost"
                    size="sm"
                    onClick={() => void validation.refetch()}
                  />
                }
              />
            </LayoutContent>
          ) : (
            <LayoutContent>
              <VStack gap={4}>
                <HStack gap={2} wrap="wrap">
                  <Badge
                    variant="neutral"
                    label={
                      result.summary.pages === 1
                        ? t('designer.export.pagesOne', { count: result.summary.pages })
                        : t('designer.export.pages', { count: result.summary.pages })
                    }
                  />
                  <Badge
                    variant={result.summary.errors > 0 ? 'error' : 'success'}
                    label={t('designer.export.errors', { count: result.summary.errors })}
                  />
                  <Badge
                    variant={result.summary.warnings > 0 ? 'warning' : 'neutral'}
                    label={t('designer.export.warnings', { count: result.summary.warnings })}
                  />
                </HStack>

                {hasErrors && (
                  <Banner
                    status="error"
                    title={t('designer.export.blocking')}
                    description={t('designer.export.issue.low_effective_dpi')}
                  />
                )}

                <HStack gap={3} vAlign="end" wrap="wrap">
                  <VStack width={220}>
                    <Selector
                      label={t('designer.export.dpi')}
                      options={[150, 300].map((value) => ({
                        value: String(value),
                        label: t('designer.export.dpiOption', { dpi: value }),
                      }))}
                      value={String(dpi)}
                      onChange={(value) => {
                        if (value) setDpi(Number(value));
                      }}
                    />
                  </VStack>
                  <VStack width={180}>
                    <Selector
                      label={t('designer.export.colorSpace')}
                      options={[
                        { value: 'srgb', label: t('designer.export.colorSpace.srgb') },
                        { value: 'cmyk', label: t('designer.export.colorSpace.cmyk') },
                      ]}
                      value={colorSpace}
                      onChange={(value) => {
                        if (value === 'srgb' || value === 'cmyk') setColorSpace(value);
                      }}
                    />
                  </VStack>
                  <CheckboxInput
                    label={t('designer.export.cropMarks')}
                    value={cropMarks}
                    onChange={setCropMarks}
                  />
                  <CheckboxInput
                    label={t('designer.export.registrationMarks')}
                    value={registrationMarks}
                    onChange={setRegistrationMarks}
                  />
                  <CheckboxInput
                    label={t('designer.export.colorBars')}
                    value={colorBars}
                    onChange={setColorBars}
                  />
                  <CheckboxInput
                    label={t('designer.export.slug')}
                    value={includeSlug}
                    onChange={setIncludeSlug}
                  />
                  <CheckboxInput
                    label={t('designer.export.bleedArtwork')}
                    value={bleedArtwork}
                    onChange={setBleedArtwork}
                  />
                </HStack>

                {exportError && (
                  <Banner
                    status="error"
                    title={t('designer.export.error')}
                    description={exportError}
                    isDismissable
                    onDismiss={() => setExportError(null)}
                  />
                )}

                <VStack gap={3} isScrollable height="28dvh">
                  {result.pages.map((page) => (
                    <VStack key={page.pageId} gap={2}>
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Text weight="semibold">
                          {t('designer.export.page', { number: page.position + 1 })}
                        </Text>
                        {page.issues.length === 0 ? (
                          <Badge variant="success" label={t('designer.export.noIssues')} />
                        ) : (
                          page.issues.map((issue, index) => (
                            <Badge
                              key={`${page.pageId}-${issue.code}-${index}`}
                              variant={issue.severity === 'error' ? 'error' : 'warning'}
                              label={`${t(`designer.export.issue.${issue.code}` as const)} ${issueDetail(
                                issue,
                              )}`.trim()}
                            />
                          ))
                        )}
                      </HStack>
                    </VStack>
                  ))}
                </VStack>

                <Divider variant="subtle" />

                <VStack gap={3}>
                  <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
                    <VStack gap={1}>
                      <Text weight="semibold">{t('designer.export.photos.title')}</Text>
                      <Text type="supporting" color="secondary">
                        {t('designer.export.photos.description')}
                      </Text>
                    </VStack>
                    <Badge variant="info" label={t('designer.export.photos.badge')} />
                  </HStack>

                  <HStack gap={3} vAlign="end" wrap="wrap">
                    <VStack width={260}>
                      <Selector
                        label={t('designer.export.photos.size')}
                        options={[
                          { value: '4cun', label: t('designer.export.photos.size.4cun') },
                          { value: '4r', label: t('designer.export.photos.size.4r') },
                        ]}
                        value={photoSize}
                        onChange={(value) => {
                          if (value === '4cun' || value === '4r') setPhotoSize(value);
                        }}
                      />
                    </VStack>
                    <VStack width={180}>
                      <Selector
                        label={t('designer.export.photos.orientation')}
                        options={[
                          { value: 'auto', label: t('designer.export.photos.orientation.auto') },
                          {
                            value: 'portrait',
                            label: t('designer.export.photos.orientation.portrait'),
                          },
                          {
                            value: 'landscape',
                            label: t('designer.export.photos.orientation.landscape'),
                          },
                        ]}
                        value={photoOrientation}
                        onChange={(value) => {
                          if (value === 'auto' || value === 'portrait' || value === 'landscape') {
                            setPhotoOrientation(value);
                          }
                        }}
                      />
                    </VStack>
                    <Button
                      label={
                        isExportingPhotos
                          ? t('designer.export.photos.exporting')
                          : t('designer.export.photos.action')
                      }
                      variant="secondary"
                      icon={<StudioIcon name="images" />}
                      isLoading={isExportingPhotos}
                      isDisabled={!hasPages || isExportingPhotos}
                      onClick={() => void downloadPhotos()}
                    />
                    <Button
                      label={t('designer.export.photos.background')}
                      variant="ghost"
                      icon={<StudioIcon name="layers" />}
                      isLoading={startJob.isPending}
                      isDisabled={!hasPages || isExportingPhotos || startJob.isPending}
                      onClick={startPhotoExport}
                    />
                  </HStack>

                  <Text type="supporting" color="secondary">
                    {t('designer.export.photos.hint')}
                  </Text>
                  <Text type="supporting" color="secondary">
                    {t('designer.export.photos.backgroundHint')}
                  </Text>

                  {photoError && (
                    <Banner
                      status="error"
                      title={t('designer.export.photos.error')}
                      description={photoError}
                      isDismissable
                      onDismiss={() => setPhotoError(null)}
                    />
                  )}
                  {photoResult && (
                    <Banner
                      status="success"
                      title={t('designer.export.photos.success', { count: photoResult.photos })}
                    />
                  )}
                </VStack>

                <Divider variant="subtle" />

                <VStack gap={3}>
                  <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
                    <Text weight="semibold">{t('designer.export.background')}</Text>
                    <Button
                      label={
                        startJob.isPending
                          ? t('designer.export.starting')
                          : t('designer.export.startBackground')
                      }
                      variant="secondary"
                      icon={<StudioIcon name="layers" />}
                      isLoading={startJob.isPending}
                      isDisabled={!hasPages || hasErrors || startJob.isPending}
                      onClick={startBackgroundExport}
                    />
                  </HStack>
                  <Text type="supporting" color="secondary">
                    {t('designer.export.backgroundHint')}
                  </Text>

                  {jobActionError && (
                    <Banner
                      status="error"
                      title={t('designer.export.error')}
                      description={
                        jobActionError instanceof ApiError
                          ? jobActionError.message
                          : t('designer.export.error')
                      }
                      isDismissable
                      onDismiss={clearJobErrors}
                    />
                  )}

                  {jobsQuery.isError && (
                    <Banner
                      status="warning"
                      title={t('designer.export.jobs')}
                      description={
                        jobsQuery.error instanceof ApiError
                          ? jobsQuery.error.message
                          : t('designer.export.error')
                      }
                      endContent={
                        <Button
                          label={t('common.retry')}
                          variant="ghost"
                          size="sm"
                          onClick={() => void jobsQuery.refetch()}
                        />
                      }
                    />
                  )}

                  {selectedJob && (
                    <Card variant="muted" padding={3}>
                      <VStack gap={2}>
                        <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
                          <HStack gap={2} vAlign="center" wrap="wrap">
                            <Badge
                              variant={jobStatusVariant(selectedJob.status)}
                              label={t(JOB_STATUS_LABELS[selectedJob.status])}
                            />
                            <Text type="supporting" color="secondary">
                              {formatJobTime(selectedJob.createdAt)}
                            </Text>
                            <Text type="supporting" color="secondary">
                              {selectedJob.settings.filename}
                            </Text>
                          </HStack>
                          <HStack gap={2} wrap="wrap">
                            {selectedJob.canCancel && isActiveJob(selectedJob.status) && (
                              <Button
                                label={t('designer.export.job.cancel')}
                                variant="secondary"
                                size="sm"
                                isLoading={
                                  cancelJob.isPending && cancelJob.variables === selectedJob.id
                                }
                                onClick={() => cancelExport(selectedJob.id)}
                              />
                            )}
                            {selectedJob.canRetry &&
                              (selectedJob.status === 'failed' ||
                                selectedJob.status === 'cancelled') && (
                                <Button
                                  label={t('designer.export.job.retry')}
                                  variant="secondary"
                                  size="sm"
                                  isLoading={
                                    retryJob.isPending && retryJob.variables === selectedJob.id
                                  }
                                  onClick={() => retryExport(selectedJob.id)}
                                />
                              )}
                            {selectedJob.canDownload && selectedJob.status === 'succeeded' && (
                              <Button
                                label={
                                  selectedJob.settings.format === 'images'
                                    ? t('designer.export.job.downloadZip')
                                    : t('designer.export.job.download')
                                }
                                variant="primary"
                                size="sm"
                                icon={<StudioIcon name="printer" />}
                                onClick={() => downloadJob(selectedJob)}
                              />
                            )}
                          </HStack>
                        </HStack>

                        <ProgressBar
                          label={t('designer.export.job.progress', {
                            progress: selectedJob.progress,
                          })}
                          value={selectedJob.progress}
                          max={100}
                          variant={jobProgressVariant(selectedJob.status)}
                        />

                        {selectedJob.status === 'failed' && (
                          <Banner
                            status="error"
                            title={t('designer.export.job.failed')}
                            description={selectedJob.error ?? t('designer.export.error')}
                          />
                        )}
                        {selectedJob.status === 'cancelled' && (
                          <Banner status="warning" title={t('designer.export.job.cancelled')} />
                        )}
                      </VStack>
                    </Card>
                  )}

                  {jobs.length > 0 ? (
                    <VStack gap={1}>
                      <Text weight="semibold">{t('designer.export.jobs')}</Text>
                      <VStack isScrollable height={Math.min(160, jobs.length * 56 + 8)}>
                        <List hasDividers density="compact">
                          {jobs.map((job) => (
                            <ListItem
                              key={job.id}
                              label={formatJobTime(job.createdAt)}
                              description={
                                job.status === 'queued' || job.status === 'running'
                                  ? t('designer.export.job.progress', { progress: job.progress })
                                  : job.status === 'failed' && job.error
                                    ? job.error
                                    : job.settings.filename
                              }
                              isSelected={job.id === activeJobId}
                              onClick={() => setSelectedJobId(job.id)}
                              startContent={<StudioIcon name="printer" color="secondary" />}
                              endContent={
                                <Badge
                                  variant={jobStatusVariant(job.status)}
                                  label={t(JOB_STATUS_LABELS[job.status])}
                                />
                              }
                            />
                          ))}
                        </List>
                      </VStack>
                    </VStack>
                  ) : (
                    !jobsQuery.isPending &&
                    !jobsQuery.isError && (
                      <Text type="supporting" color="secondary">
                        {t('designer.export.job.none')}
                      </Text>
                    )
                  )}
                </VStack>
              </VStack>
            </LayoutContent>
          )
        }
        footer={
          validation.isPending || validation.isError || !result ? undefined : (
            <LayoutFooter hasDivider>
              <HStack justify="between" gap={2} wrap="wrap">
                <Button label={t('designer.export.close')} variant="secondary" onClick={onClose} />
                <HStack gap={2} wrap="wrap">
                  <Button
                    label={t('designer.export.pageJpeg')}
                    variant="secondary"
                    icon={<StudioIcon name="printer" />}
                    isDisabled={!currentPageId}
                    onClick={downloadPage}
                  />
                  <Button
                    label={isExporting ? t('designer.export.exporting') : t('designer.export.pdf')}
                    variant="primary"
                    isLoading={isExporting}
                    isDisabled={!hasPages || hasErrors || isExporting}
                    onClick={() => void downloadPdf()}
                  />
                </HStack>
              </HStack>
            </LayoutFooter>
          )
        }
      />
    </Dialog>
  );
}
