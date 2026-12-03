import 'server-only';

import { randomUUID } from 'node:crypto';

import type { DirectoryListing } from '@/lib/api-types';
import { ConflictError, AppError, NotFoundError } from '@/lib/errors';
import { getFilesystemBrowser } from '@/lib/fs';
import type { BrowseOptions } from '@/lib/fs/browser';
import { analyzeVideoAndWait, cancelVideoAnalysis, queueVideoAnalysis } from './jobs';
import { getVideo, importVideoFromRoot, isVideoFilename } from './service';
import type {
  VideoBatch,
  VideoBatchItem,
  VideoBatchListResponse,
  VideoBatchResponse,
  VideoBatchStartInput,
  VideoBatchStartResponse,
  VideoBatchStatus,
} from './batch-types';
import type { VideoDetail } from './types';

const MAX_BATCH_VIDEOS = 500;
const MAX_BATCH_DIRECTORIES = 2000;
const BROWSE_PAGE_SIZE = 500;
const PAUSE_POLL_MS = 250;
const MAX_LISTED_BATCHES = 20;

/** One directory listing read from the configured filesystem browser. */
export type VideoBatchBrowser = (
  rootId: string,
  path: string,
  options: BrowseOptions,
) => Promise<DirectoryListing>;

export interface VideoBatchFolderInput {
  rootId: string;
  path: string;
  recursive: boolean;
}

export interface VideoBatchFolderResult {
  videoIds: string[];
  imported: number;
  duplicates: number;
  skipped: number;
}

export interface VideoBatchFileImportResult {
  videoId: string;
  duplicate: boolean;
}

/** Import one file relative to a configured root. */
export type VideoBatchFileImporter = (input: {
  rootId: string;
  path: string;
}) => Promise<VideoBatchFileImportResult>;

export interface VideoBatchManagerDeps {
  analyze: (videoId: string, signal: AbortSignal) => Promise<void>;
  queue: (videoId: string) => Promise<void>;
  getVideo: (id: string) => Promise<VideoDetail>;
  importFolder: (input: VideoBatchFolderInput) => Promise<VideoBatchFolderResult>;
  isVideoFile: (name: string) => boolean;
}

export interface VideoBatchManagerOptions extends Partial<VideoBatchManagerDeps> {
  /** Idle poll used between videos while paused. Injectable for fast tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  createId?: () => string;
  /** Abort the worker owned by the single-video jobs module. */
  cancel?: (videoId: string) => boolean;
  /** Directory reader used by the default folder importer. */
  browse?: VideoBatchBrowser;
  /** Per-file importer used by the default folder importer. */
  importVideo?: VideoBatchFileImporter;
}

export interface VideoBatchManager {
  startVideoBatch(input: VideoBatchStartInput): Promise<VideoBatchStartResponse>;
  getVideoBatch(id: string): VideoBatch;
  listVideoBatches(): VideoBatch[];
  pauseVideoBatch(id: string): VideoBatch;
  resumeVideoBatch(id: string): VideoBatch;
  cancelVideoBatch(id: string): VideoBatch;
  retryFailedVideoBatch(id: string): Promise<VideoBatchResponse>;
  /** Resolves when the runner reaches a terminal state (used by tests). */
  waitForBatch(id: string): Promise<void>;
}

interface RuntimeBatch {
  id: string;
  status: VideoBatchStatus;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  total: number;
  completed: number;
  failed: number;
  skipped: number;
  currentVideoId: string | null;
  items: VideoBatchItem[];
  controller: AbortController | null;
  wake: (() => void) | null;
  completion: Promise<void>;
  resolveCompletion: () => void;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const defaultBrowse: VideoBatchBrowser = (rootId, path, options) =>
  getFilesystemBrowser().browse(rootId, path, options);

const defaultImportVideo: VideoBatchFileImporter = async ({ rootId, path }) => {
  const result = await importVideoFromRoot(rootId, path, false);
  return { videoId: result.video.id, duplicate: result.duplicate };
};

/**
 * Walk a configured root and import every video file. Traversal is breadth
 * first and pages through directory listings so large folders are bounded by
 * the batch cap rather than by listing size.
 */
export async function importVideosFromFolder(
  input: VideoBatchFolderInput,
  deps: {
    browse: VideoBatchBrowser;
    importVideo: VideoBatchFileImporter;
    isVideoFile: (name: string) => boolean;
  },
): Promise<VideoBatchFolderResult> {
  const files: string[] = [];
  const directories = [input.path];
  const seenDirectories = new Set(directories);
  let visited = 0;

  while (directories.length > 0 && files.length < MAX_BATCH_VIDEOS) {
    if (visited >= MAX_BATCH_DIRECTORIES) {
      break;
    }
    visited += 1;
    const directory = directories.shift()!;
    let offset = 0;
    for (;;) {
      const listing = await deps.browse(input.rootId, directory, {
        imagesOnly: false,
        includeDirectories: true,
        limit: BROWSE_PAGE_SIZE,
        offset,
      });
      for (const entry of listing.entries) {
        if (entry.kind === 'file') {
          if (deps.isVideoFile(entry.name) && files.length < MAX_BATCH_VIDEOS) {
            files.push(entry.path);
          }
        } else if (input.recursive && !seenDirectories.has(entry.path)) {
          seenDirectories.add(entry.path);
          directories.push(entry.path);
        }
      }
      if (!listing.hasMore || listing.entries.length === 0) {
        break;
      }
      offset += listing.entries.length;
    }
  }

  const videoIds: string[] = [];
  let imported = 0;
  let duplicates = 0;
  let skipped = 0;
  for (const file of files) {
    try {
      const result = await deps.importVideo({ rootId: input.rootId, path: file });
      videoIds.push(result.videoId);
      if (result.duplicate) {
        duplicates += 1;
      } else {
        imported += 1;
      }
    } catch {
      skipped += 1;
    }
  }

  return { videoIds, imported, duplicates, skipped };
}

class VideoBatchManagerImpl implements VideoBatchManager {
  private readonly batches = new Map<string, RuntimeBatch>();

  private readonly analyze: VideoBatchManagerDeps['analyze'];
  private readonly queue: VideoBatchManagerDeps['queue'];
  private readonly getVideo: VideoBatchManagerDeps['getVideo'];
  private readonly importFolder: VideoBatchManagerDeps['importFolder'];
  private readonly isVideoFile: VideoBatchManagerDeps['isVideoFile'];
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => Date;
  private readonly createId: () => string;
  private readonly cancel: (videoId: string) => boolean;

  constructor(options: VideoBatchManagerOptions = {}) {
    this.sleep = options.sleep ?? defaultSleep;
    this.now = options.now ?? (() => new Date());
    this.createId = options.createId ?? (() => randomUUID());
    this.cancel = options.cancel ?? cancelVideoAnalysis;
    this.analyze = options.analyze ?? ((videoId, signal) => analyzeVideoAndWait(videoId, signal));
    this.queue = options.queue ?? ((videoId) => queueVideoAnalysis(videoId));
    this.getVideo = options.getVideo ?? ((id) => getVideo(id));
    this.isVideoFile = options.isVideoFile ?? isVideoFilename;

    const browse = options.browse ?? defaultBrowse;
    const importVideo = options.importVideo ?? defaultImportVideo;
    this.importFolder =
      options.importFolder ??
      ((input) =>
        importVideosFromFolder(input, { browse, importVideo, isVideoFile: this.isVideoFile }));
  }

  async startVideoBatch(input: VideoBatchStartInput): Promise<VideoBatchStartResponse> {
    const hasFolder =
      typeof input.rootId === 'string' && input.rootId.length > 0 && typeof input.path === 'string';

    let imported = 0;
    let duplicates = 0;
    let skipped = 0;
    let candidateIds: string[];

    if (hasFolder) {
      const result = await this.importFolder({
        rootId: input.rootId!,
        path: input.path!,
        recursive: input.recursive === true,
      });
      imported = result.imported;
      duplicates = result.duplicates;
      skipped = result.skipped;
      candidateIds = result.videoIds;
    } else {
      candidateIds = Array.isArray(input.videoIds) ? input.videoIds : [];
    }

    const seen = new Set<string>();
    const items: VideoBatchItem[] = [];
    for (const rawId of candidateIds) {
      if (typeof rawId !== 'string' || rawId.length === 0) {
        skipped += 1;
        continue;
      }
      if (seen.has(rawId)) {
        continue;
      }
      seen.add(rawId);
      try {
        const video = await this.getVideo(rawId);
        items.push({
          videoId: video.id,
          filename: video.filename,
          status: 'pending',
          progress: 0,
          stage: null,
          error: null,
        });
      } catch (error) {
        if (error instanceof NotFoundError) {
          skipped += 1;
          continue;
        }
        throw error;
      }
    }

    if (items.length === 0) {
      throw new AppError(400, 'video_batch_empty', 'no videos were available to analyze');
    }

    const batch = this.createBatch(items);
    const snapshot = this.snapshot(batch);
    void this.run(batch);
    return { batch: snapshot, imported, duplicates, skipped };
  }

  getVideoBatch(id: string): VideoBatch {
    return this.snapshot(this.requireBatch(id));
  }

  listVideoBatches(): VideoBatchListResponse['items'] {
    return [...this.batches.values()]
      .toReversed()
      .slice(0, MAX_LISTED_BATCHES)
      .map((batch) => this.snapshot(batch));
  }

  pauseVideoBatch(id: string): VideoBatch {
    const batch = this.requireBatch(id);
    if (batch.status === 'paused') {
      return this.snapshot(batch);
    }
    if (batch.status !== 'running') {
      throw new ConflictError('the video batch is not running', { batchId: id });
    }
    batch.status = 'paused';
    return this.snapshot(batch);
  }

  resumeVideoBatch(id: string): VideoBatch {
    const batch = this.requireBatch(id);
    if (batch.status === 'running') {
      return this.snapshot(batch);
    }
    if (batch.status !== 'paused') {
      throw new ConflictError('the video batch is not paused', { batchId: id });
    }
    batch.status = 'running';
    batch.wake?.();
    return this.snapshot(batch);
  }

  cancelVideoBatch(id: string): VideoBatch {
    const batch = this.requireBatch(id);
    if (batch.status === 'cancelled') {
      return this.snapshot(batch);
    }
    if (batch.status === 'completed') {
      throw new ConflictError('the video batch has already completed', { batchId: id });
    }

    batch.status = 'cancelled';
    batch.finishedAt ??= this.nowIso();
    const currentVideoId = batch.currentVideoId;
    if (currentVideoId) {
      batch.controller?.abort();
      this.cancel(currentVideoId);
    }

    for (const item of batch.items) {
      if (item.status === 'queued' || item.status === 'running') {
        item.status = 'cancelled';
        item.stage = 'cancelled';
        item.error = item.error ?? 'analysis cancelled';
      } else if (item.status === 'pending') {
        item.status = 'skipped';
        batch.skipped += 1;
      }
    }

    batch.currentVideoId = null;
    batch.wake?.();
    return this.snapshot(batch);
  }

  async retryFailedVideoBatch(id: string): Promise<VideoBatchResponse> {
    const batch = this.requireBatch(id);
    const failedIds = batch.items
      .filter((item) => item.status === 'failed')
      .map((item) => item.videoId);
    const started = await this.startVideoBatch({ videoIds: failedIds });
    return { batch: started.batch };
  }

  async waitForBatch(id: string): Promise<void> {
    await this.requireBatch(id).completion;
  }

  private createBatch(items: VideoBatchItem[]): RuntimeBatch {
    const { promise: completion, resolve: resolveCompletion } = Promise.withResolvers<void>();
    const batch: RuntimeBatch = {
      id: this.createId(),
      status: 'running',
      createdAt: this.nowIso(),
      startedAt: this.nowIso(),
      finishedAt: null,
      total: items.length,
      completed: 0,
      failed: 0,
      skipped: 0,
      currentVideoId: null,
      items,
      controller: null,
      wake: null,
      completion,
      resolveCompletion,
    };
    this.batches.set(batch.id, batch);
    return batch;
  }

  private requireBatch(id: string): RuntimeBatch {
    const batch = this.batches.get(id);
    if (!batch) {
      throw new NotFoundError('video batch not found', { batchId: id });
    }
    return batch;
  }

  private snapshot(batch: RuntimeBatch): VideoBatch {
    return {
      id: batch.id,
      status: batch.status,
      createdAt: batch.createdAt,
      startedAt: batch.startedAt,
      finishedAt: batch.finishedAt,
      total: batch.total,
      completed: batch.completed,
      failed: batch.failed,
      skipped: batch.skipped,
      currentVideoId: batch.currentVideoId,
      canPause: batch.status === 'running',
      canResume: batch.status === 'paused',
      canCancel: batch.status === 'running' || batch.status === 'paused',
      items: batch.items.map((item) => ({ ...item })),
    };
  }

  private nowIso(): string {
    return this.now().toISOString();
  }

  private async waitWhilePaused(batch: RuntimeBatch): Promise<void> {
    if (batch.status !== 'paused') {
      return;
    }
    const wake = new Promise<void>((resolve) => {
      batch.wake = resolve;
    });
    try {
      await Promise.race([this.sleep(PAUSE_POLL_MS), wake]);
    } finally {
      batch.wake = null;
    }
  }

  private async run(batch: RuntimeBatch): Promise<void> {
    try {
      for (const item of batch.items) {
        while (batch.status === 'paused') {
          await this.waitWhilePaused(batch);
        }
        if (batch.status === 'cancelled') {
          break;
        }
        if (item.status !== 'pending') {
          continue;
        }
        await this.runItem(batch, item);
      }
    } finally {
      if (batch.status === 'running' || batch.status === 'paused') {
        batch.status = 'completed';
      }
      batch.currentVideoId = null;
      batch.controller = null;
      batch.finishedAt ??= this.nowIso();
      batch.resolveCompletion();
    }
  }

  private async runItem(batch: RuntimeBatch, item: VideoBatchItem): Promise<void> {
    batch.currentVideoId = item.videoId;
    item.status = 'queued';
    item.stage = 'queued';
    item.progress = 0;
    item.error = null;

    const controller = new AbortController();
    batch.controller = controller;
    let polling = true;
    const progressLoop = (async () => {
      for (;;) {
        if (!polling) break;
        try {
          const video = await this.getVideo(item.videoId);
          if (!polling) break;
          item.progress = Math.max(0, Math.min(100, video.analysisProgress));
          item.stage = video.analysisStage ?? item.stage;
          if (video.analysisStatus === 'running' || video.analysisStatus === 'queued') {
            item.status = 'running';
          }
        } catch {
          // The final refresh below reports the durable outcome.
        }
        await this.sleep(750);
      }
    })();

    try {
      await this.queue(item.videoId);
      await this.analyze(item.videoId, controller.signal);
    } catch {
      // A failed video must not abort the batch; the durable row is refreshed
      // below and mapped to a failed item.
    } finally {
      polling = false;
      await progressLoop;
    }

    const aborted = controller.signal.aborted || batch.status === 'cancelled';
    let video: VideoDetail | null = null;
    try {
      video = await this.getVideo(item.videoId);
    } catch {
      video = null;
    }
    if (batch.controller === controller) {
      batch.controller = null;
    }

    if (aborted) {
      if (item.status === 'queued' || item.status === 'running' || item.status === 'pending') {
        item.status = 'cancelled';
        item.stage = 'cancelled';
        item.error = item.error ?? 'analysis cancelled';
      }
      batch.currentVideoId = null;
      return;
    }

    if (!video) {
      item.status = 'failed';
      item.stage = 'failed';
      item.error = 'video analysis failed';
      batch.failed += 1;
      batch.currentVideoId = null;
      return;
    }

    item.filename = video.filename || item.filename;
    item.progress = Math.max(0, Math.min(100, video.analysisProgress));
    item.stage = video.analysisStage;
    item.error = video.analysisError;

    switch (video.analysisStatus) {
      case 'failed':
        item.status = 'failed';
        item.error = video.analysisError ?? 'video analysis failed';
        batch.failed += 1;
        break;
      case 'cancelled':
        item.status = 'cancelled';
        item.error = video.analysisError ?? 'analysis cancelled';
        break;
      case 'succeeded':
        item.status = 'succeeded';
        item.progress = 100;
        item.stage = video.analysisStage ?? 'ready';
        batch.completed += 1;
        break;
      default:
        // The runner resolved without a durable terminal status. Treat the
        // video as done so the queue can move on.
        item.status = 'succeeded';
        item.progress = 100;
        item.stage = video.analysisStage ?? 'ready';
        batch.completed += 1;
        break;
    }

    batch.currentVideoId = null;
  }
}

export function createVideoBatchManager(options: VideoBatchManagerOptions = {}): VideoBatchManager {
  return new VideoBatchManagerImpl(options);
}

let singleton: VideoBatchManager | undefined;

export function getVideoBatchManager(): VideoBatchManager {
  if (!singleton) {
    singleton = createVideoBatchManager();
  }
  return singleton;
}

export function startVideoBatch(input: VideoBatchStartInput): Promise<VideoBatchStartResponse> {
  return getVideoBatchManager().startVideoBatch(input);
}

export function getVideoBatch(id: string): VideoBatch {
  return getVideoBatchManager().getVideoBatch(id);
}

export function listVideoBatches(): VideoBatch[] {
  return getVideoBatchManager().listVideoBatches();
}

export function pauseVideoBatch(id: string): VideoBatch {
  return getVideoBatchManager().pauseVideoBatch(id);
}

export function resumeVideoBatch(id: string): VideoBatch {
  return getVideoBatchManager().resumeVideoBatch(id);
}

export function cancelVideoBatch(id: string): VideoBatch {
  return getVideoBatchManager().cancelVideoBatch(id);
}

export function retryFailedVideoBatch(id: string): Promise<VideoBatchResponse> {
  return getVideoBatchManager().retryFailedVideoBatch(id);
}
