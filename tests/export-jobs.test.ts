import { describe, expect, it } from 'vitest';

import type { ExportJob, JsonObject } from '@/lib/db/schema';
import { AppError, ConflictError } from '@/lib/errors';
import {
  buildExportFilename,
  computeRetentionCutoff,
  toSummary,
  type CreateExportJobRecord,
  type ExportJobRepository,
  type ExportJobUpdate,
} from '@/lib/export/job-repository';
import { createExportJobManager, type ExportJobManagerDeps } from '@/lib/export/jobs';
import type { ExportJobSettings } from '@/lib/export/job-types';
import type { StorageProvider, StoredObject } from '@/lib/storage/types';

const SETTINGS: ExportJobSettings = {
  dpi: 300,
  pageIds: [],
  cropMarks: true,
  registrationMarks: false,
  colorBars: false,
  includeSlug: false,
  bleedArtwork: true,
  format: 'pdf',
  colorSpace: 'srgb',
  filename: 'Summer-Album-300dpi.pdf',
};

const TERMINAL: ReadonlySet<string> = new Set(['succeeded', 'failed', 'cancelled']);

function cloneRow(row: ExportJob): ExportJob {
  return {
    ...row,
    settings: { ...row.settings },
    pageRange: [...row.pageRange],
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
    startedAt: row.startedAt ? new Date(row.startedAt) : null,
    completedAt: row.completedAt ? new Date(row.completedAt) : null,
  };
}

/** In-memory repository implementing the same contract as the Drizzle one. */
class MemoryRepository implements ExportJobRepository {
  readonly rows = new Map<string, ExportJob>();
  readonly progressUpdates: Array<{ id: string; progress: number }> = [];

  constructor(private readonly clock: () => Date) {}

  async create(input: CreateExportJobRecord): Promise<ExportJob> {
    const row: ExportJob = {
      id: input.id,
      projectId: input.albumId,
      status: input.status ?? 'queued',
      format: input.settings.format,
      settings: { ...input.settings } as unknown as JsonObject,
      pageRange: [],
      outputStorageKey: null,
      outputSizeBytes: null,
      progress: 0,
      error: null,
      startedAt: null,
      completedAt: null,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.rows.set(row.id, row);
    return cloneRow(row);
  }

  async get(id: string): Promise<ExportJob | null> {
    const row = this.rows.get(id);
    return row ? cloneRow(row) : null;
  }

  async listByAlbum(albumId: string, limit = 20): Promise<ExportJob[]> {
    return [...this.rows.values()]
      .filter((row) => row.projectId === albumId)
      .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map(cloneRow);
  }

  async claim(id: string, now: Date): Promise<ExportJob | null> {
    const row = this.rows.get(id);
    if (!row || row.status !== 'queued') return null;
    row.status = 'running';
    row.startedAt = now;
    row.error = null;
    row.updatedAt = now;
    return cloneRow(row);
  }

  async claimNext(now: Date): Promise<ExportJob | null> {
    const candidate = [...this.rows.values()]
      .filter((row) => row.status === 'queued')
      .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
    return candidate ? this.claim(candidate.id, now) : null;
  }

  async update(id: string, patch: ExportJobUpdate): Promise<ExportJob | null> {
    const row = this.rows.get(id);
    if (!row) return null;

    if (patch.status !== undefined) row.status = patch.status;
    if (patch.progress !== undefined) {
      row.progress = patch.progress;
      this.progressUpdates.push({ id, progress: patch.progress });
    }
    if (patch.error !== undefined) row.error = patch.error;
    if (patch.startedAt !== undefined) row.startedAt = patch.startedAt;
    if (patch.completedAt !== undefined) row.completedAt = patch.completedAt;
    if (patch.outputStorageKey !== undefined) row.outputStorageKey = patch.outputStorageKey;
    if (patch.outputSizeBytes !== undefined) row.outputSizeBytes = patch.outputSizeBytes;
    if (patch.settings !== undefined) row.settings = { ...patch.settings } as unknown as JsonObject;
    row.updatedAt = this.clock();
    return cloneRow(row);
  }

  async recoverStale(cutoff: Date, now: Date, error: string): Promise<ExportJob[]> {
    const recovered: ExportJob[] = [];
    for (const row of this.rows.values()) {
      if (row.status !== 'running' || row.updatedAt.getTime() >= cutoff.getTime()) continue;
      row.status = 'failed';
      row.error = error;
      row.completedAt = now;
      row.updatedAt = now;
      recovered.push(cloneRow(row));
    }
    return recovered;
  }

  async deleteExpired(cutoff: Date): Promise<ExportJob[]> {
    const deleted: ExportJob[] = [];
    for (const row of this.rows.values()) {
      if (!TERMINAL.has(row.status)) continue;
      const age = row.completedAt ?? row.createdAt;
      if (age.getTime() < cutoff.getTime()) {
        deleted.push(cloneRow(row));
        this.rows.delete(row.id);
      }
    }
    return deleted;
  }
}

class MemoryStorage implements Pick<StorageProvider, 'put' | 'delete'> {
  readonly objects = new Map<string, Uint8Array>();
  readonly deleted: string[] = [];

  async put(key: string, data: Uint8Array, contentType?: string): Promise<StoredObject> {
    this.objects.set(key, data);
    return {
      key,
      sizeBytes: data.byteLength,
      contentType: contentType ?? null,
      etag: null,
      lastModified: null,
      metadata: {},
    };
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
    this.deleted.push(key);
  }
}

const successRender: ExportJobManagerDeps['render'] = async (_albumId, options) => {
  options.onProgress?.(10);
  options.onProgress?.(55);
  options.onProgress?.(100);
  return {
    bytes: new Uint8Array([1, 2, 3, 4]),
    filename: 'server-generated.pdf',
    pages: 2,
    dpi: options.dpi,
  };
};

interface HarnessOptions {
  render?: ExportJobManagerDeps['render'];
  start?: Date;
  retentionDays?: number;
  albumName?: string;
}

function harness(options: HarnessOptions = {}) {
  let current = options.start ?? new Date('2026-01-15T00:00:00.000Z');
  const now = (): Date => current;
  const repository = new MemoryRepository(now);
  const storage = new MemoryStorage();
  let sequence = 0;

  const manager = createExportJobManager({
    repository,
    render: options.render ?? successRender,
    storage,
    getAlbum: async (albumId) => {
      if (albumId === 'missing') {
        throw new AppError(404, 'album_not_found', 'album not found', { albumId });
      }
      return { name: options.albumName ?? 'Summer Album' };
    },
    now,
    createId: () => `job-${++sequence}`,
    retentionDays: options.retentionDays ?? 7,
    progressThrottleMs: 0,
  });

  return {
    manager,
    repository,
    storage,
    now,
    setNow: (value: Date) => {
      current = value;
    },
  };
}

function daysBefore(date: Date, days: number): Date {
  return new Date(date.getTime() - days * 24 * 60 * 60 * 1000);
}

function makeRow(overrides: Partial<ExportJob> = {}): ExportJob {
  return {
    id: 'job-1',
    projectId: 'album-1',
    status: 'queued',
    format: 'pdf',
    settings: { ...SETTINGS } as unknown as JsonObject,
    pageRange: [],
    outputStorageKey: null,
    outputSizeBytes: null,
    progress: 0,
    error: null,
    startedAt: null,
    completedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('export job manager', () => {
  it('creates a queued job and completes it with progress and a stored PDF', async () => {
    const { manager, repository, storage } = harness();

    const created = await manager.createExportJob('album-1', { dpi: 200 });
    expect(created.status).toBe('queued');
    expect(created.settings).toMatchObject({
      dpi: 200,
      pageIds: [],
      cropMarks: true,
      registrationMarks: false,
      colorBars: false,
      includeSlug: false,
      bleedArtwork: true,
      format: 'pdf',
      colorSpace: 'srgb',
      filename: 'Summer-Album-200dpi.pdf',
    });

    await manager.waitForJob(created.id);
    const job = await manager.getExportJob(created.id);

    expect(job.status).toBe('succeeded');
    expect(job.progress).toBe(100);
    expect(job.outputSizeBytes).toBe(4);
    expect(job.downloadUrl).toBe(`/api/v1/exports/${created.id}/download`);
    expect(job.canDownload).toBe(true);
    expect(job.canCancel).toBe(false);
    expect(job.canRetry).toBe(false);
    expect(job.error).toBeNull();
    expect(job.startedAt).not.toBeNull();
    expect(job.completedAt).not.toBeNull();

    const key = `exports/${created.id}/server-generated.pdf`;
    expect([...storage.objects.keys()]).toEqual([key]);
    expect((await repository.get(created.id))?.outputStorageKey).toBe(key);
    expect(repository.progressUpdates.map((update) => update.progress)).toEqual(
      expect.arrayContaining([10, 55, 100]),
    );
  });

  it('recovers running jobs whose worker stopped heartbeating', async () => {
    const { manager, repository, setNow } = harness();
    const stale = makeRow({
      id: 'stale-1',
      status: 'running',
      startedAt: new Date('2026-01-15T00:00:00.000Z'),
      updatedAt: new Date('2026-01-15T00:00:00.000Z'),
    });
    repository.rows.set(stale.id, stale);
    setNow(new Date('2026-01-15T00:20:00.000Z'));

    expect(await manager.recoverStaleJobs()).toBe(1);
    expect((await manager.getExportJob(stale.id)).status).toBe('failed');
  });

  it('stores a photo ZIP job with its own settings and mime type', async () => {
    const { manager, storage } = harness({
      render: async (_albumId, options) => {
        expect(options.format).toBe('images');
        expect(options.photoSize).toBe('4r');
        expect(options.photoOrientation).toBe('landscape');
        options.onProgress?.(50);
        return {
          bytes: new Uint8Array([9, 8, 7]),
          filename: '',
          pages: 2,
          dpi: options.dpi,
          mimeType: 'application/zip',
        };
      },
    });

    const created = await manager.createExportJob('album-1', {
      format: 'images',
      size: '4r',
      orientation: 'landscape',
      dpi: 300,
    });
    expect(created.format).toBe('images');
    expect(created.settings).toMatchObject({
      format: 'images',
      photoSize: '4r',
      photoOrientation: 'landscape',
      filename: 'Summer-Album-4r-300dpi.zip',
    });

    await manager.waitForJob(created.id);
    const job = await manager.getExportJob(created.id);
    expect(job.status).toBe('succeeded');
    expect(job.format).toBe('images');
    expect([...storage.objects.keys()]).toEqual([
      `exports/${created.id}/Summer-Album-4r-300dpi.zip`,
    ]);

    const artifact = await manager.getExportJobArtifact(created.id);
    expect(artifact).toMatchObject({
      filename: 'Summer-Album-4r-300dpi.zip',
      mimeType: 'application/zip',
    });
  });

  it('applies the default print settings and server filename', async () => {
    const { manager } = harness();

    const created = await manager.createExportJob('album-1', {});
    expect(created.settings).toMatchObject({
      dpi: 300,
      pageIds: [],
      cropMarks: true,
      registrationMarks: false,
      colorBars: false,
      includeSlug: false,
      bleedArtwork: true,
      format: 'pdf',
      colorSpace: 'srgb',
      filename: 'Summer-Album-300dpi.pdf',
    });

    await manager.waitForJob(created.id);
  });

  it('rejects an invalid dpi and an unknown album before inserting a row', async () => {
    const { manager, repository } = harness();

    await expect(manager.createExportJob('album-1', { dpi: 400 })).rejects.toMatchObject({
      code: 'invalid_dpi',
    });
    await expect(manager.createExportJob('missing', {})).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(repository.rows.size).toBe(0);
  });

  it('marks the job failed with a sanitized error when rendering fails', async () => {
    const { manager, storage } = harness({
      render: async () => {
        throw new Error('render exploded at postgresql://user:secret@db:5432/app');
      },
    });

    const created = await manager.createExportJob('album-1', {});
    await manager.waitForJob(created.id);
    const job = await manager.getExportJob(created.id);

    expect(job.status).toBe('failed');
    expect(job.error).toBe('render exploded at postgresql://<redacted>');
    expect(job.canRetry).toBe(true);
    expect(job.canCancel).toBe(false);
    expect(job.downloadUrl).toBeNull();
    expect(job.completedAt).not.toBeNull();
    expect([...storage.objects.keys()]).toEqual([]);
  });

  it('cancels a running job through the abort signal and is idempotent', async () => {
    const started = Promise.withResolvers<void>();

    const render: ExportJobManagerDeps['render'] = (_albumId, options) =>
      new Promise((_resolve, reject) => {
        started.resolve();
        const onAbort = () => reject(new AppError(499, 'export_cancelled', 'export cancelled'));
        if (options.signal?.aborted) {
          onAbort();
        } else {
          options.signal?.addEventListener('abort', onAbort, { once: true });
        }
      });

    const { manager } = harness({ render });
    const created = await manager.createExportJob('album-1', {});
    await started.promise;

    const cancelled = await manager.cancelExportJob(created.id);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.canCancel).toBe(false);

    await manager.waitForJob(created.id);
    const job = await manager.getExportJob(created.id);
    expect(job.status).toBe('cancelled');
    expect(job.downloadUrl).toBeNull();

    expect((await manager.cancelExportJob(created.id)).status).toBe('cancelled');
  });

  it('lets only one worker claim a queued job', async () => {
    const { manager, repository, storage, now } = harness();
    const second = createExportJobManager({
      repository,
      render: successRender,
      storage,
      getAlbum: async () => ({ name: 'Summer Album' }),
      now,
      createId: () => 'unused',
      retentionDays: 7,
      progressThrottleMs: 0,
    });
    await repository.create({
      id: 'job-shared',
      albumId: 'album-1',
      settings: SETTINGS,
      now: now(),
    });

    const claims = await Promise.all([manager.runWorkerOnce(), second.runWorkerOnce()]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if ((await repository.get('job-shared'))?.status === 'succeeded') break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const job = await manager.getExportJob('job-shared');
    expect(job.status).toBe('succeeded');
    expect([...storage.objects.keys()]).toHaveLength(1);
  });

  it('refuses to cancel a failed job and returns a succeeded job unchanged', async () => {
    const { manager } = harness({
      render: async () => {
        throw new Error('nope');
      },
    });

    const failed = await manager.createExportJob('album-1', {});
    await manager.waitForJob(failed.id);
    await expect(manager.cancelExportJob(failed.id)).rejects.toBeInstanceOf(ConflictError);

    const successful = harness();
    const succeeded = await successful.manager.createExportJob('album-1', {
      dpi: 150,
    });
    await successful.manager.waitForJob(succeeded.id);
    const unchanged = await successful.manager.cancelExportJob(succeeded.id);
    expect(unchanged.status).toBe('succeeded');
    expect(unchanged.canDownload).toBe(true);
  });

  it('retries a failed job, deleting its previous output object first', async () => {
    let attempts = 0;
    const render: ExportJobManagerDeps['render'] = async (_albumId, options) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('temporary failure');
      }
      options.onProgress?.(50);
      return {
        bytes: new Uint8Array([7, 8, 9]),
        filename: 'retried.pdf',
        pages: 1,
        dpi: options.dpi,
      };
    };

    const { manager, repository, storage } = harness({ render });
    const created = await manager.createExportJob('album-1', {});
    await manager.waitForJob(created.id);
    expect((await manager.getExportJob(created.id)).status).toBe('failed');

    const staleKey = 'exports/stale/previous.pdf';
    storage.objects.set(staleKey, new Uint8Array([0]));
    await repository.update(created.id, { outputStorageKey: staleKey });

    const retried = await manager.retryExportJob(created.id);
    expect(retried.status).toBe('queued');
    expect(retried.progress).toBe(0);
    expect(retried.error).toBeNull();
    expect(storage.objects.has(staleKey)).toBe(false);

    await manager.waitForJob(created.id);
    const job = await manager.getExportJob(created.id);
    expect(job.status).toBe('succeeded');
    expect(job.progress).toBe(100);
    expect([...storage.objects.keys()]).toEqual([`exports/${created.id}/retried.pdf`]);

    await expect(manager.retryExportJob(created.id)).rejects.toBeInstanceOf(ConflictError);
  });

  it('deletes expired terminal rows and their output objects but keeps recent and running rows', async () => {
    const now = new Date('2026-01-15T00:00:00.000Z');
    const { manager, repository, storage } = harness({ start: now, retentionDays: 7 });

    await repository.create({
      id: 'old-succeeded',
      albumId: 'album-1',
      settings: SETTINGS,
      status: 'succeeded',
      now: daysBefore(now, 8),
    });
    const oldKey = 'exports/old-succeeded/Summer-Album-300dpi.pdf';
    storage.objects.set(oldKey, new Uint8Array([1]));
    await repository.update('old-succeeded', {
      completedAt: daysBefore(now, 8),
      outputStorageKey: oldKey,
      outputSizeBytes: 1,
    });

    await repository.create({
      id: 'recent-failed',
      albumId: 'album-1',
      settings: SETTINGS,
      status: 'failed',
      now: daysBefore(now, 2),
    });
    await repository.update('recent-failed', { completedAt: daysBefore(now, 2) });

    await repository.create({
      id: 'running-old',
      albumId: 'album-1',
      settings: SETTINGS,
      status: 'running',
      now: daysBefore(now, 30),
    });

    await repository.create({
      id: 'cancelled-no-completion',
      albumId: 'album-1',
      settings: SETTINGS,
      status: 'cancelled',
      now: daysBefore(now, 30),
    });

    const removed = await manager.cleanupExpiredExportJobs();

    expect(removed).toBe(2);
    expect(repository.rows.has('old-succeeded')).toBe(false);
    expect(repository.rows.has('cancelled-no-completion')).toBe(false);
    expect(repository.rows.has('recent-failed')).toBe(true);
    expect(repository.rows.has('running-old')).toBe(true);
    expect(storage.objects.has(oldKey)).toBe(false);
    expect(storage.deleted).toContain(oldKey);
  });

  it('lists the newest jobs for an album, capped at 20', async () => {
    const now = new Date('2026-01-15T00:00:00.000Z');
    const { manager, repository } = harness({ start: now });

    for (let index = 0; index < 25; index += 1) {
      await repository.create({
        id: `seed-${index}`,
        albumId: 'album-1',
        settings: SETTINGS,
        status: 'running',
        now: new Date(now.getTime() - index * 60_000),
      });
    }

    const items = await manager.listAlbumExportJobs('album-1');
    expect(items).toHaveLength(20);
    expect(items[0]?.id).toBe('seed-0');
    expect(items[19]?.id).toBe('seed-19');
  });
});

describe('export job summary', () => {
  it('derives cancel, retry and download flags from the row state', () => {
    const queued = toSummary(makeRow({ status: 'queued' }));
    expect(queued.canCancel).toBe(true);
    expect(queued.canRetry).toBe(false);
    expect(queued.downloadUrl).toBeNull();

    const running = toSummary(makeRow({ status: 'running', progress: 40 }));
    expect(running.canCancel).toBe(true);
    expect(running.progress).toBe(40);

    const failed = toSummary(makeRow({ status: 'failed', error: 'boom' }));
    expect(failed.canCancel).toBe(false);
    expect(failed.canRetry).toBe(true);
    expect(failed.canDownload).toBe(false);
    expect(failed.error).toBe('boom');

    const cancelled = toSummary(makeRow({ status: 'cancelled' }));
    expect(cancelled.canRetry).toBe(true);

    const succeeded = toSummary(
      makeRow({
        status: 'succeeded',
        progress: 100,
        outputStorageKey: 'exports/job-1/Summer-Album-300dpi.pdf',
        outputSizeBytes: 1234,
        completedAt: new Date('2026-01-02T00:00:00.000Z'),
      }),
    );
    expect(succeeded.canDownload).toBe(true);
    expect(succeeded.downloadUrl).toBe('/api/v1/exports/job-1/download');
    expect(succeeded.outputSizeBytes).toBe(1234);
    expect(succeeded.completedAt).toBe('2026-01-02T00:00:00.000Z');

    const succeededWithoutArtifact = toSummary(makeRow({ status: 'succeeded' }));
    expect(succeededWithoutArtifact.canDownload).toBe(false);
    expect(succeededWithoutArtifact.downloadUrl).toBeNull();
  });

  it('normalizes partial stored settings back to the public contract', () => {
    const summary = toSummary(
      makeRow({ settings: { dpi: 999, pageIds: ['page-1', 7], filename: '' } as JsonObject }),
    );
    expect(summary.settings).toEqual({
      dpi: 300,
      pageIds: ['page-1'],
      cropMarks: true,
      registrationMarks: false,
      colorBars: false,
      includeSlug: false,
      bleedArtwork: true,
      format: 'pdf',
      colorSpace: 'srgb',
      filename: 'album-300dpi.pdf',
    });
  });
});

describe('export job helpers', () => {
  it('sanitizes album names into a safe PDF filename', () => {
    expect(buildExportFilename('My Album: Vol. 1', 300)).toBe('My-Album-Vol-1-300dpi.pdf');
    expect(buildExportFilename('../../etc/passwd', 300)).toBe('etc-passwd-300dpi.pdf');
    expect(buildExportFilename('***', 150)).toBe('album-150dpi.pdf');
    expect(buildExportFilename('', 300)).toBe('album-300dpi.pdf');
  });

  it('computes the retention cutoff from the injected clock', () => {
    const now = new Date('2026-01-15T00:00:00.000Z');
    expect(computeRetentionCutoff(now, 7).toISOString()).toBe('2026-01-08T00:00:00.000Z');
    expect(computeRetentionCutoff(now, 1).toISOString()).toBe('2026-01-14T00:00:00.000Z');
    expect(computeRetentionCutoff(now, 0).toISOString()).toBe(now.toISOString());
  });
});
