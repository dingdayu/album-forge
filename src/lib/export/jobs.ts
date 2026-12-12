import 'server-only';

import { randomUUID } from 'node:crypto';

import { getAlbum } from '@/lib/albums/service';
import { env } from '@/lib/config/env';
import type { ExportJob } from '@/lib/db/schema';
import { AppError, ConflictError, sanitizeErrorMessage } from '@/lib/errors';
import { getStorage } from '@/lib/storage';
import type { StorageProvider } from '@/lib/storage/types';

import {
  buildExportFilename,
  buildPhotoExportFilename,
  computeRetentionCutoff,
  createExportJobRepository,
  parseExportJobSettings,
  toSummary,
  EXPORT_JOB_HISTORY_LIMIT,
  type ExportJobRepository,
} from './job-repository';
import {
  PHOTO_EXPORT_SIZES,
  type PhotoExportOrientation,
  type PhotoExportSize,
} from './photo-types';
import { exportAlbumPhotos } from './photos';
import { exportAlbumPdf } from './service';
import type {
  CreateExportJobInput,
  ExportJobFormat,
  ExportJobSettings,
  ExportJobStatus,
  ExportJobSummary,
} from './job-types';

/**
 * In-process export worker with durable PostgreSQL state.
 *
 * The worker mirrors the video batch manager: the API returns a snapshot
 * immediately, progress is written to the row while rendering, and a process
 * restart leaves the row as `queued`/`running` so the user can retry it.
 */

const DEFAULT_DPI = 300;
const MIN_DPI = 72;
const MAX_PDF_DPI = 300;
const MAX_PHOTO_DPI = 600;
const DEFAULT_RETENTION_DAYS = 7;
const DEFAULT_PROGRESS_THROTTLE_MS = 1000;
const DEFAULT_STALE_AFTER_MS = 15 * 60 * 1000;
const MAX_ERROR_LENGTH = 2000;

export interface ExportRenderOptions {
  dpi: number;
  pageIds: readonly string[];
  cropMarks: boolean;
  registrationMarks: boolean;
  colorBars: boolean;
  includeSlug: boolean;
  bleedArtwork: boolean;
  colorSpace: 'srgb' | 'cmyk';
  format: ExportJobFormat;
  photoSize?: PhotoExportSize;
  photoOrientation?: PhotoExportOrientation;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

export interface ExportRenderResult {
  bytes: Uint8Array;
  filename: string;
  pages: number;
  dpi: number;
  /** Defaults to `application/pdf` when omitted. */
  mimeType?: string;
}

export type ExportRender = (
  albumId: string,
  options: ExportRenderOptions,
) => Promise<ExportRenderResult>;

export type ExportJobStorage = Pick<StorageProvider, 'put' | 'delete'>;

export interface ExportJobManagerDeps {
  repository: ExportJobRepository;
  render: ExportRender;
  storage: ExportJobStorage;
  getAlbum: (albumId: string) => Promise<{ name: string }>;
  now?: () => Date;
  createId?: () => string;
  retentionDays?: number;
  /** Minimum interval between progress writes; `0` writes every change (tests). */
  progressThrottleMs?: number;
  /** Fail a running job with no heartbeat after this many milliseconds. */
  staleAfterMs?: number;
}

export interface ExportJobArtifact {
  storageKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number | null;
}

export interface ExportJobManager {
  createExportJob(albumId: string, input: CreateExportJobInput): Promise<ExportJobSummary>;
  runExportJob(jobId: string): Promise<void>;
  /** Claim and run one queued job; returns false when the queue is empty. */
  runWorkerOnce(): Promise<boolean>;
  getExportJob(jobId: string): Promise<ExportJobSummary>;
  listAlbumExportJobs(albumId: string): Promise<ExportJobSummary[]>;
  cancelExportJob(jobId: string): Promise<ExportJobSummary>;
  retryExportJob(jobId: string): Promise<ExportJobSummary>;
  cleanupExpiredExportJobs(): Promise<number>;
  /** Fail running jobs whose worker stopped sending heartbeats. */
  recoverStaleJobs(): Promise<number>;
  getExportJobArtifact(jobId: string): Promise<ExportJobArtifact | null>;
  /** Resolves when the in-process worker for a job reaches a terminal state. */
  waitForJob(jobId: string): Promise<void>;
}

function exportJobNotFound(jobId: string): AppError {
  return new AppError(404, 'export_job_not_found', 'export job not found', { jobId });
}

/**
 * Apply defaults and validate the print settings. `filename` is always
 * generated on the server from the album name and the resolved dpi.
 */
export function resolveExportJobSettings(
  input: CreateExportJobInput,
  albumName: string,
): ExportJobSettings {
  const format: ExportJobFormat = input.format ?? 'pdf';
  const maxDpi = format === 'images' ? MAX_PHOTO_DPI : MAX_PDF_DPI;
  const dpi = input.dpi ?? DEFAULT_DPI;
  if (!Number.isInteger(dpi) || dpi < MIN_DPI || dpi > maxDpi) {
    throw new AppError(
      400,
      'invalid_dpi',
      format === 'images'
        ? 'photo export dpi must be between 72 and 600'
        : 'PDF export dpi must be between 72 and 300',
    );
  }
  const pageIds = input.pageIds ? [...new Set(input.pageIds)] : [];

  if (format === 'images') {
    const photoSize = input.size ?? '4cun';
    if (!(photoSize in PHOTO_EXPORT_SIZES)) {
      throw new AppError(400, 'invalid_photo_size', 'unknown photo export size', {
        size: photoSize,
      });
    }
    return {
      dpi,
      pageIds,
      cropMarks: true,
      registrationMarks: false,
      colorBars: false,
      includeSlug: false,
      bleedArtwork: true,
      colorSpace: 'srgb',
      format,
      photoSize,
      photoOrientation: input.orientation ?? 'auto',
      filename: buildPhotoExportFilename(albumName, photoSize, dpi),
    };
  }

  return {
    dpi,
    pageIds,
    cropMarks: input.cropMarks ?? true,
    registrationMarks: input.registrationMarks ?? false,
    colorBars: input.colorBars ?? false,
    includeSlug: input.includeSlug ?? false,
    bleedArtwork: input.bleedArtwork ?? true,
    colorSpace: input.colorSpace ?? 'srgb',
    format,
    filename: buildExportFilename(albumName, dpi),
  };
}

function storageKeyFor(jobId: string, filename: string): string {
  return `exports/${jobId}/${filename}`;
}

function isAbortError(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof AppError && error.statusCode === 499);
}

class ExportJobManagerImpl implements ExportJobManager {
  private readonly repository: ExportJobRepository;
  private readonly render: ExportRender;
  private readonly storage: ExportJobStorage;
  private readonly albumLookup: ExportJobManagerDeps['getAlbum'];
  private readonly now: () => Date;
  private readonly createId: () => string;
  private readonly retentionDays: number;
  private readonly progressThrottleMs: number;
  private readonly staleAfterMs: number;

  private readonly controllers = new Map<string, AbortController>();
  private readonly completions = new Map<string, Promise<void>>();
  private readonly active = new Set<string>();
  private readonly cancelRequested = new Set<string>();

  constructor(deps: ExportJobManagerDeps) {
    this.repository = deps.repository;
    this.render = deps.render;
    this.storage = deps.storage;
    this.albumLookup = deps.getAlbum;
    this.now = deps.now ?? (() => new Date());
    this.createId = deps.createId ?? (() => randomUUID());
    this.retentionDays = deps.retentionDays ?? DEFAULT_RETENTION_DAYS;
    this.progressThrottleMs = deps.progressThrottleMs ?? DEFAULT_PROGRESS_THROTTLE_MS;
    this.staleAfterMs = deps.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
  }

  async createExportJob(albumId: string, input: CreateExportJobInput): Promise<ExportJobSummary> {
    const album = await this.albumLookup(albumId);
    const settings = resolveExportJobSettings(input, album.name);
    const row = await this.repository.create({
      id: this.createId(),
      albumId,
      settings,
      status: 'queued',
      now: this.now(),
    });
    this.fireCleanup();
    this.start(row);
    return toSummary(row);
  }

  async getExportJob(jobId: string): Promise<ExportJobSummary> {
    const row = await this.requireJob(jobId);
    return toSummary(row);
  }

  async listAlbumExportJobs(albumId: string): Promise<ExportJobSummary[]> {
    this.fireCleanup();
    const rows = await this.repository.listByAlbum(albumId, EXPORT_JOB_HISTORY_LIMIT);
    return rows.map(toSummary);
  }

  async cancelExportJob(jobId: string): Promise<ExportJobSummary> {
    const row = await this.requireJob(jobId);

    // Idempotent for a job that already reached a state where cancelling is a
    // no-op. `failed` is terminal but not cancellable.
    if (row.status === 'cancelled' || row.status === 'succeeded') {
      return toSummary(row);
    }
    if (row.status === 'failed') {
      throw new ConflictError('the export job cannot be cancelled', {
        jobId,
        status: row.status,
      });
    }

    this.cancelRequested.add(jobId);
    this.controllers.get(jobId)?.abort();
    const updated = await this.repository.update(jobId, {
      status: 'cancelled',
      completedAt: this.now(),
    });
    if (!updated) {
      throw exportJobNotFound(jobId);
    }
    return toSummary(updated);
  }

  async retryExportJob(jobId: string): Promise<ExportJobSummary> {
    // If a cancellation is still unwinding, let the old worker finish before
    // resetting the row; otherwise the old completion can overwrite the retry.
    await this.completions.get(jobId);
    const row = await this.requireJob(jobId);
    if (row.status !== 'failed' && row.status !== 'cancelled') {
      throw new ConflictError('only failed or cancelled export jobs can be retried', {
        jobId,
        status: row.status,
      });
    }

    if (row.outputStorageKey) {
      await this.storage.delete(row.outputStorageKey).catch(() => {});
    }

    this.cancelRequested.delete(jobId);
    const updated = await this.repository.update(jobId, {
      status: 'queued',
      progress: 0,
      error: null,
      startedAt: null,
      completedAt: null,
      outputStorageKey: null,
      outputSizeBytes: null,
    });
    if (!updated) {
      throw exportJobNotFound(jobId);
    }

    this.start(updated);
    return toSummary(updated);
  }

  async recoverStaleJobs(): Promise<number> {
    const now = this.now();
    const cutoff = new Date(now.getTime() - this.staleAfterMs);
    const rows = await this.repository.recoverStale(
      cutoff,
      now,
      'export worker stopped responding; retry the job',
    );
    return rows.length;
  }

  async cleanupExpiredExportJobs(): Promise<number> {
    const cutoff = computeRetentionCutoff(this.now(), this.retentionDays);
    const rows = await this.repository.deleteExpired(cutoff);
    await Promise.all(
      rows.map(async (row) => {
        if (!row.outputStorageKey) return;
        await this.storage.delete(row.outputStorageKey).catch(() => {});
      }),
    );
    return rows.length;
  }

  async getExportJobArtifact(jobId: string): Promise<ExportJobArtifact | null> {
    const row = await this.repository.get(jobId);
    if (!row || row.status !== 'succeeded' || !row.outputStorageKey) {
      return null;
    }
    const settings = parseExportJobSettings(row.settings);
    return {
      storageKey: row.outputStorageKey,
      filename: settings.filename,
      mimeType: settings.format === 'images' ? 'application/zip' : 'application/pdf',
      sizeBytes: row.outputSizeBytes ?? null,
    };
  }

  async waitForJob(jobId: string): Promise<void> {
    await this.completions.get(jobId);
  }

  async runExportJob(jobId: string): Promise<void> {
    const claimed = await this.repository.claim(jobId, this.now());
    if (!claimed) {
      return;
    }
    await this.executeClaimed(claimed);
  }

  async runWorkerOnce(): Promise<boolean> {
    const claimed = await this.repository.claimNext(this.now());
    if (!claimed) {
      return false;
    }
    await this.executeClaimed(claimed);
    return true;
  }

  private async executeClaimed(row: ExportJob): Promise<void> {
    const jobId = row.id;
    if (this.active.has(jobId)) {
      return;
    }
    this.active.add(jobId);
    try {
      const settings = parseExportJobSettings(row.settings);
      const controller = new AbortController();
      this.controllers.set(jobId, controller);
      if (this.cancelRequested.has(jobId)) {
        controller.abort();
      }

      const progressWrites: Promise<void>[] = [];
      let lastWrittenAt = Number.NEGATIVE_INFINITY;
      let lastWrittenProgress = -1;

      const persistProgress = (value: number): void => {
        if (!Number.isFinite(value)) return;
        const progress = Math.max(0, Math.min(100, Math.round(value)));
        if (progress === lastWrittenProgress) return;
        const timestamp = this.now().getTime();
        if (
          progress < 100 &&
          this.progressThrottleMs > 0 &&
          timestamp - lastWrittenAt < this.progressThrottleMs
        ) {
          return;
        }
        lastWrittenProgress = progress;
        lastWrittenAt = timestamp;
        progressWrites.push(
          this.repository
            .update(jobId, { progress })
            .then(() => undefined)
            .catch(() => undefined),
        );
      };

      let outputStorageKey: string | null = null;
      try {
        const result = await this.render(row.projectId, {
          dpi: settings.dpi,
          pageIds: settings.pageIds,
          cropMarks: settings.cropMarks,
          registrationMarks: settings.registrationMarks,
          colorBars: settings.colorBars,
          includeSlug: settings.includeSlug,
          bleedArtwork: settings.bleedArtwork,
          colorSpace: settings.colorSpace,
          format: settings.format,
          photoSize: settings.photoSize,
          photoOrientation: settings.photoOrientation,
          onProgress: persistProgress,
          signal: controller.signal,
        });

        if (controller.signal.aborted) {
          throw new AppError(499, 'export_cancelled', 'export cancelled');
        }

        await Promise.all(progressWrites);

        const filename = result.filename || settings.filename;
        const key = storageKeyFor(jobId, filename);
        const stored = await this.storage.put(
          key,
          result.bytes,
          result.mimeType ?? (settings.format === 'images' ? 'application/zip' : 'application/pdf'),
        );
        outputStorageKey = stored.key;

        // A cancel that arrived while the PDF was being written wins: remove the
        // fresh object and finish as cancelled instead of reporting success.
        if (controller.signal.aborted) {
          await this.storage.delete(stored.key).catch(() => {});
          throw new AppError(499, 'export_cancelled', 'export cancelled');
        }

        // Another worker may have cancelled the row while this process was
        // rendering. Do not resurrect it as succeeded.
        const latest = await this.repository.get(jobId);
        if (latest?.status === 'cancelled') {
          await this.storage.delete(stored.key).catch(() => {});
          return;
        }

        await this.repository.update(jobId, {
          status: 'succeeded',
          progress: 100,
          error: null,
          outputStorageKey: stored.key,
          outputSizeBytes:
            typeof stored.sizeBytes === 'number' ? stored.sizeBytes : result.bytes.byteLength,
          completedAt: this.now(),
        });
      } catch (error) {
        await Promise.all(progressWrites);

        if (isAbortError(error, controller.signal)) {
          await this.repository.update(jobId, {
            status: 'cancelled',
            completedAt: this.now(),
          });
        } else {
          if (outputStorageKey) {
            await this.storage.delete(outputStorageKey).catch(() => {});
          }
          const message = sanitizeErrorMessage(error).slice(0, MAX_ERROR_LENGTH);
          await this.repository.update(jobId, {
            status: 'failed',
            error: message || 'export failed',
            completedAt: this.now(),
          });
        }
      } finally {
        if (this.controllers.get(jobId) === controller) {
          this.controllers.delete(jobId);
        }
      }
    } finally {
      this.active.delete(jobId);
      this.cancelRequested.delete(jobId);
    }
  }

  private start(row: ExportJob): void {
    const completion = this.runExportJob(row.id).catch(() => undefined);
    this.completions.set(row.id, completion);
    void completion.finally(() => {
      if (this.completions.get(row.id) === completion) {
        this.completions.delete(row.id);
      }
    });
  }

  private async requireJob(jobId: string): Promise<ExportJob> {
    const row = await this.repository.get(jobId);
    if (!row) {
      throw exportJobNotFound(jobId);
    }
    return row;
  }

  private fireCleanup(): void {
    void this.cleanupExpiredExportJobs().catch(() => undefined);
  }
}

export function createExportJobManager(deps: ExportJobManagerDeps): ExportJobManager {
  return new ExportJobManagerImpl(deps);
}

let workerTimer: ReturnType<typeof setInterval> | null = null;
let workerTicking = false;

/**
 * Start a small polling worker in this Node process. Multiple processes can run
 * this loop safely because jobs are claimed with `FOR UPDATE SKIP LOCKED` in the
 * repository. The loop is idempotent.
 */
export function startExportWorkerLoop(intervalMs = 2_000): void {
  if (workerTimer) return;
  const manager = getExportJobManager();
  void manager.recoverStaleJobs().catch(() => undefined);
  const tick = (): void => {
    if (workerTicking) return;
    workerTicking = true;
    void (async () => {
      try {
        while (await manager.runWorkerOnce()) {
          // Drain the queue before waiting for the next tick.
        }
      } catch {
        // The next tick retries; individual job failures are persisted.
      } finally {
        workerTicking = false;
      }
    })();
  };
  tick();
  workerTimer = setInterval(tick, intervalMs);
  workerTimer.unref?.();
}

export function stopExportWorkerLoop(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}

function createDefaultExportJobManager(): ExportJobManager {
  return createExportJobManager({
    repository: createExportJobRepository(),
    render: (albumId, options) =>
      options.format === 'images'
        ? exportAlbumPhotos(albumId, {
            dpi: options.dpi,
            pageIds: options.pageIds,
            size: options.photoSize,
            orientation: options.photoOrientation,
            onProgress: options.onProgress,
            signal: options.signal,
          })
        : exportAlbumPdf(albumId, options),
    storage: getStorage(),
    getAlbum,
    retentionDays: env.EXPORT_RETENTION_DAYS,
    staleAfterMs: env.EXPORT_STALE_MINUTES * 60 * 1000,
  });
}

let singleton: ExportJobManager | undefined;

export function getExportJobManager(): ExportJobManager {
  if (!singleton) {
    singleton = createDefaultExportJobManager();
    startExportWorkerLoop();
  }
  return singleton;
}

export function createExportJob(
  albumId: string,
  input: CreateExportJobInput,
): Promise<ExportJobSummary> {
  return getExportJobManager().createExportJob(albumId, input);
}

export function getExportJob(jobId: string): Promise<ExportJobSummary> {
  return getExportJobManager().getExportJob(jobId);
}

export function runExportJob(jobId: string): Promise<void> {
  return getExportJobManager().runExportJob(jobId);
}

export function listAlbumExportJobs(albumId: string): Promise<ExportJobSummary[]> {
  return getExportJobManager().listAlbumExportJobs(albumId);
}

export function cancelExportJob(jobId: string): Promise<ExportJobSummary> {
  return getExportJobManager().cancelExportJob(jobId);
}

export function retryExportJob(jobId: string): Promise<ExportJobSummary> {
  return getExportJobManager().retryExportJob(jobId);
}

export function recoverStaleExportJobs(): Promise<number> {
  return getExportJobManager().recoverStaleJobs();
}

export function cleanupExpiredExportJobs(): Promise<number> {
  return getExportJobManager().cleanupExpiredExportJobs();
}

export function getExportJobArtifact(jobId: string): Promise<ExportJobArtifact | null> {
  return getExportJobManager().getExportJobArtifact(jobId);
}

export type { ExportJobStatus };

// Pure row/settings helpers live in the repository module; re-export them so
// callers that only talk to the job service do not need a second import.
export { buildExportFilename, computeRetentionCutoff, toSummary } from './job-repository';
