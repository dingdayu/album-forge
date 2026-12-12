import 'server-only';

import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import { db } from '@/lib/db/client';
import { exportJobs, type ExportJob, type JsonObject } from '@/lib/db/schema';
import type {
  ExportJobFormat,
  ExportJobSettings,
  ExportJobStatus,
  ExportJobSummary,
} from './job-types';
import type { PhotoExportOrientation, PhotoExportSize } from './photo-types';

/**
 * Persistence for background PDF export jobs.
 *
 * The repository only talks to `export_jobs`; it never throws domain errors and
 * never touches object storage. `jobs.ts` owns the worker, cancellation and
 * retention rules.
 */

export const EXPORT_JOB_HISTORY_LIMIT = 20;

const TERMINAL_STATUSES: readonly ExportJobStatus[] = ['succeeded', 'failed', 'cancelled'];
const DEFAULT_DPI = 300;
const MIN_DPI = 72;
const MAX_DPI = 300;
const MAX_PHOTO_DPI = 600;

export function isTerminalExportStatus(status: ExportJobStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export interface CreateExportJobRecord {
  id: string;
  albumId: string;
  settings: ExportJobSettings;
  status?: ExportJobStatus;
  now: Date;
}

export interface ExportJobUpdate {
  status?: ExportJobStatus;
  progress?: number;
  error?: string | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  outputStorageKey?: string | null;
  outputSizeBytes?: number | null;
  settings?: ExportJobSettings;
}

export interface ExportJobRepository {
  create(input: CreateExportJobRecord): Promise<ExportJob>;
  get(id: string): Promise<ExportJob | null>;
  /** Newest first, capped by `limit` (defaults to the public history limit). */
  listByAlbum(albumId: string, limit?: number): Promise<ExportJob[]>;
  update(id: string, patch: ExportJobUpdate): Promise<ExportJob | null>;
  /**
   * Atomically move a queued job to running. Returns null when another worker
   * already claimed it (or it is terminal).
   */
  claim(id: string, now: Date): Promise<ExportJob | null>;
  /**
   * Atomically claim the oldest queued job using `FOR UPDATE SKIP LOCKED`.
   * Multiple processes can poll this safely.
   */
  claimNext(now: Date): Promise<ExportJob | null>;
  /**
   * Mark `running` rows whose last heartbeat is older than `cutoff` as failed.
   * Returns the recovered rows so the UI can surface them as retryable.
   */
  recoverStale(cutoff: Date, now: Date, error: string): Promise<ExportJob[]>;
  /**
   * Delete terminal rows whose retention age (`completedAt`, falling back to
   * `createdAt`) is older than `cutoff` and return the removed rows so the
   * caller can delete their output objects.
   */
  deleteExpired(cutoff: Date): Promise<ExportJob[]>;
}

function clampDpi(value: unknown, maxDpi = MAX_DPI): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_DPI;
  }
  const dpi = Math.round(value);
  return dpi >= MIN_DPI && dpi <= maxDpi ? dpi : DEFAULT_DPI;
}

/**
 * Normalize the stored JSON document back into the frozen public contract.
 * Older/partial rows fall back to the same defaults used at creation time.
 */
export function parseExportJobSettings(value: unknown): ExportJobSettings {
  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const format: ExportJobFormat = raw.format === 'images' ? 'images' : 'pdf';
  const dpi = clampDpi(raw.dpi, format === 'images' ? MAX_PHOTO_DPI : MAX_DPI);
  const rawPageIds = raw.pageIds;
  const pageIds = Array.isArray(rawPageIds)
    ? rawPageIds.filter((pageId): pageId is string => typeof pageId === 'string')
    : [];
  const photoSize: PhotoExportSize = raw.photoSize === '4r' ? '4r' : '4cun';
  const photoOrientation: PhotoExportOrientation =
    raw.photoOrientation === 'portrait' || raw.photoOrientation === 'landscape'
      ? raw.photoOrientation
      : 'auto';
  const filename =
    typeof raw.filename === 'string' && raw.filename.trim().length > 0
      ? raw.filename
      : format === 'images'
        ? buildPhotoExportFilename('album', photoSize, dpi)
        : `album-${dpi}dpi.pdf`;

  return {
    dpi,
    pageIds,
    cropMarks: typeof raw.cropMarks === 'boolean' ? raw.cropMarks : true,
    registrationMarks: raw.registrationMarks === true,
    colorBars: raw.colorBars === true,
    includeSlug: raw.includeSlug === true,
    bleedArtwork: typeof raw.bleedArtwork === 'boolean' ? raw.bleedArtwork : true,
    format,
    colorSpace: raw.colorSpace === 'cmyk' ? 'cmyk' : 'srgb',
    ...(format === 'images' ? { photoSize, photoOrientation } : {}),
    filename,
  };
}

function toStoredSettings(settings: ExportJobSettings): JsonObject {
  return { ...settings } as unknown as JsonObject;
}

function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

/** Normalize an album name into a safe filename segment (no path separators). */
export function sanitizeFilenamePart(value: string): string {
  const cleaned = value
    .normalize('NFKD')
    .replaceAll(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');
  return cleaned || 'album';
}

export function buildExportFilename(albumName: string, dpi: number): string {
  return `${sanitizeFilenamePart(albumName)}-${clampDpi(dpi)}dpi.pdf`;
}

export function buildPhotoExportFilename(
  albumName: string,
  size: PhotoExportSize,
  dpi: number,
): string {
  return `${sanitizeFilenamePart(albumName)}-${size}-${clampDpi(dpi, MAX_PHOTO_DPI)}dpi.zip`;
}

/** Retention age is measured from completion, or creation for rows that never finished. */
export function computeRetentionCutoff(now: Date, retentionDays: number): Date {
  const days = Number.isFinite(retentionDays) && retentionDays > 0 ? Math.floor(retentionDays) : 0;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export function exportDownloadUrl(jobId: string): string {
  return `/api/v1/exports/${jobId}/download`;
}

export function toSummary(row: ExportJob): ExportJobSummary {
  const settings = parseExportJobSettings(row.settings);
  const canCancel = row.status === 'queued' || row.status === 'running';
  const canRetry = row.status === 'failed' || row.status === 'cancelled';
  const canDownload = row.status === 'succeeded' && Boolean(row.outputStorageKey);

  return {
    id: row.id,
    albumId: row.projectId,
    status: row.status,
    format: settings.format,
    progress: row.progress,
    error: row.error,
    settings,
    outputSizeBytes: row.outputSizeBytes ?? null,
    downloadUrl: canDownload ? exportDownloadUrl(row.id) : null,
    createdAt: row.createdAt.toISOString(),
    startedAt: toIso(row.startedAt),
    completedAt: toIso(row.completedAt),
    canCancel,
    canRetry,
    canDownload,
  };
}

function updateValues(patch: ExportJobUpdate): Partial<typeof exportJobs.$inferInsert> {
  const values: Partial<typeof exportJobs.$inferInsert> = {};
  if (patch.status !== undefined) values.status = patch.status;
  if (patch.progress !== undefined) values.progress = patch.progress;
  if (patch.error !== undefined) values.error = patch.error;
  if (patch.startedAt !== undefined) values.startedAt = patch.startedAt;
  if (patch.completedAt !== undefined) values.completedAt = patch.completedAt;
  if (patch.outputStorageKey !== undefined) values.outputStorageKey = patch.outputStorageKey;
  if (patch.outputSizeBytes !== undefined) values.outputSizeBytes = patch.outputSizeBytes;
  if (patch.settings !== undefined) values.settings = toStoredSettings(patch.settings);
  return values;
}

/** Drizzle-backed repository used by the default manager. */
export function createExportJobRepository(): ExportJobRepository {
  return {
    async create(input) {
      const [row] = await db
        .insert(exportJobs)
        .values({
          id: input.id,
          projectId: input.albumId,
          status: input.status ?? 'queued',
          format: input.settings.format,
          settings: toStoredSettings(input.settings),
          pageRange: [],
          progress: 0,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning();
      if (!row) {
        throw new Error('failed to create export job');
      }
      return row;
    },

    async get(id) {
      const [row] = await db.select().from(exportJobs).where(eq(exportJobs.id, id)).limit(1);
      return row ?? null;
    },

    async listByAlbum(albumId, limit = EXPORT_JOB_HISTORY_LIMIT) {
      const bounded = Math.min(Math.max(1, limit), 100);
      return db
        .select()
        .from(exportJobs)
        .where(eq(exportJobs.projectId, albumId))
        .orderBy(desc(exportJobs.createdAt))
        .limit(bounded);
    },

    async claim(id, now) {
      const [row] = await db
        .update(exportJobs)
        .set({ status: 'running', startedAt: now, error: null, updatedAt: now })
        .where(and(eq(exportJobs.id, id), eq(exportJobs.status, 'queued')))
        .returning();
      return row ?? null;
    },

    async claimNext(now) {
      return db.transaction(async (tx) => {
        const [candidate] = await tx
          .select()
          .from(exportJobs)
          .where(eq(exportJobs.status, 'queued'))
          .orderBy(exportJobs.createdAt)
          .limit(1)
          .for('update', { skipLocked: true });
        if (!candidate) return null;
        const [row] = await tx
          .update(exportJobs)
          .set({ status: 'running', startedAt: now, error: null, updatedAt: now })
          .where(eq(exportJobs.id, candidate.id))
          .returning();
        return row ?? null;
      });
    },

    async update(id, patch) {
      const values = updateValues(patch);
      if (Object.keys(values).length === 0) {
        const [row] = await db.select().from(exportJobs).where(eq(exportJobs.id, id)).limit(1);
        return row ?? null;
      }
      const [row] = await db
        .update(exportJobs)
        .set(values)
        .where(eq(exportJobs.id, id))
        .returning();
      return row ?? null;
    },

    async recoverStale(cutoff, now, error) {
      return db
        .update(exportJobs)
        .set({ status: 'failed', error, completedAt: now, updatedAt: now })
        .where(and(eq(exportJobs.status, 'running'), sql`${exportJobs.updatedAt} < ${cutoff}`))
        .returning();
    },

    async deleteExpired(cutoff) {
      return db
        .delete(exportJobs)
        .where(
          and(
            inArray(exportJobs.status, [...TERMINAL_STATUSES]),
            sql`coalesce(${exportJobs.completedAt}, ${exportJobs.createdAt}) < ${cutoff}`,
          ),
        )
        .returning();
    },
  };
}
