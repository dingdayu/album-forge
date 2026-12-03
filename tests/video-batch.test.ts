import { describe, expect, it } from 'vitest';

import type { DirectoryListing, FilesystemEntry } from '@/lib/api-types';
import { NotFoundError } from '@/lib/errors';
import { createVideoBatchManager, type VideoBatchManagerOptions } from '@/lib/video/batch';
import type { VideoAnalysisStatus, VideoDetail } from '@/lib/video/types';

function video(id: string, overrides: Partial<VideoDetail> = {}): VideoDetail {
  return {
    id,
    filename: `${id}.mp4`,
    mimeType: 'video/mp4',
    sizeBytes: 100,
    durationMs: 1000,
    widthPx: null,
    heightPx: null,
    fps: null,
    codec: null,
    rotation: 0,
    hasAudio: false,
    sourceType: 'filesystem',
    analysisStatus: 'pending',
    analysisProgress: 0,
    analysisStage: null,
    analysisError: null,
    posterUrl: `/api/v1/videos/${id}/poster`,
    streamUrl: `/api/v1/videos/${id}/stream`,
    importedAt: new Date(0).toISOString(),
    analysisResult: null,
    analyzedAt: null,
    ...overrides,
  };
}

interface HarnessOptions {
  analyze?: VideoBatchManagerOptions['analyze'];
  browse?: VideoBatchManagerOptions['browse'];
  importVideo?: VideoBatchManagerOptions['importVideo'];
  importFolder?: VideoBatchManagerOptions['importFolder'];
  isVideoFile?: VideoBatchManagerOptions['isVideoFile'];
  fail?: Set<string>;
}

function harness(ids: string[], options: HarnessOptions = {}) {
  const videos = new Map<string, VideoDetail>(ids.map((id) => [id, video(id)]));
  const analyzeCalls: string[] = [];
  const queueCalls: string[] = [];

  const getVideo = async (id: string): Promise<VideoDetail> => {
    const found = videos.get(id);
    if (!found) {
      throw new NotFoundError('video not found', { videoId: id });
    }
    return { ...found };
  };

  const setStatus = (
    id: string,
    status: VideoAnalysisStatus,
    overrides: Partial<VideoDetail> = {},
  ): void => {
    const found = videos.get(id);
    if (!found) {
      return;
    }
    videos.set(id, { ...found, analysisStatus: status, ...overrides });
  };

  const defaultAnalyze = async (id: string, signal: AbortSignal): Promise<void> => {
    analyzeCalls.push(id);
    if (signal.aborted) {
      return;
    }
    setStatus(id, 'running', { analysisStage: 'scenes', analysisProgress: 10 });
    if (options.fail?.has(id)) {
      setStatus(id, 'failed', { analysisStage: 'failed', analysisError: 'boom' });
      throw new Error('boom');
    }
    setStatus(id, 'succeeded', { analysisStage: 'ready', analysisProgress: 100 });
  };

  const manager = createVideoBatchManager({
    analyze: options.analyze ?? defaultAnalyze,
    queue:
      options.analyze === undefined
        ? async (id) => {
            queueCalls.push(id);
            setStatus(id, 'queued');
          }
        : async () => undefined,
    getVideo,
    importFolder:
      options.importFolder ??
      (async () => ({ videoIds: [], imported: 0, duplicates: 0, skipped: 0 })),
    isVideoFile: options.isVideoFile ?? ((name) => name.toLowerCase().endsWith('.mp4')),
    browse: options.browse,
    importVideo: options.importVideo,
    sleep: async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
    },
  });

  return { manager, videos, analyzeCalls, queueCalls, getVideo, setStatus };
}

async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    if (check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error('timed out waiting for condition');
}

function entry(path: string, kind: 'file' | 'directory'): FilesystemEntry {
  const name = path.split('/').at(-1) ?? path;
  return {
    name,
    path,
    kind,
    isImage: false,
    sizeBytes: kind === 'file' ? 1 : null,
    modifiedAt: null,
    extension: kind === 'file' ? (name.split('.').at(-1) ?? null) : null,
    isSymlink: false,
  };
}

function listing(
  entries: FilesystemEntry[],
  options: { path?: string; offset?: number; total?: number; hasMore?: boolean } = {},
): DirectoryListing {
  const offset = options.offset ?? 0;
  return {
    root: { id: 'root', label: 'Root', readOnly: true, available: true },
    path: options.path ?? '',
    parent: null,
    entries,
    total: options.total ?? entries.length,
    offset,
    limit: 500,
    hasMore: options.hasMore ?? false,
  };
}

describe('video batch queue', () => {
  it('dedupes video ids while preserving order', async () => {
    const { manager, analyzeCalls } = harness(['a', 'b']);

    const started = await manager.startVideoBatch({ videoIds: ['b', 'a', 'b', 'a'] });

    expect(started.batch.total).toBe(2);
    expect(started.batch.items.map((item) => item.videoId)).toEqual(['b', 'a']);
    expect(started.skipped).toBe(0);

    await manager.waitForBatch(started.batch.id);
    expect(analyzeCalls).toEqual(['b', 'a']);
  });

  it('rejects an empty batch with video_batch_empty', async () => {
    const { manager } = harness([]);

    await expect(manager.startVideoBatch({})).rejects.toMatchObject({
      statusCode: 400,
      code: 'video_batch_empty',
    });
    await expect(manager.startVideoBatch({ videoIds: ['missing'] })).rejects.toMatchObject({
      code: 'video_batch_empty',
    });
  });

  it('skips ids that do not resolve and keeps the rest', async () => {
    const { manager } = harness(['a']);

    const started = await manager.startVideoBatch({ videoIds: ['a', 'missing'] });

    expect(started.skipped).toBe(1);
    expect(started.batch.total).toBe(1);
    expect(started.batch.items[0]?.videoId).toBe('a');

    await manager.waitForBatch(started.batch.id);
    expect(manager.getVideoBatch(started.batch.id).completed).toBe(1);
  });

  it('runs videos sequentially and completes the batch', async () => {
    const { manager, analyzeCalls } = harness(['a', 'b', 'c']);

    const started = await manager.startVideoBatch({ videoIds: ['a', 'b', 'c'] });
    expect(started.batch.status).toBe('running');
    expect(started.batch.items.every((item) => item.status === 'pending')).toBe(true);

    await manager.waitForBatch(started.batch.id);
    const batch = manager.getVideoBatch(started.batch.id);

    expect(analyzeCalls).toEqual(['a', 'b', 'c']);
    expect(batch.status).toBe('completed');
    expect(batch.completed).toBe(3);
    expect(batch.failed).toBe(0);
    expect(batch.currentVideoId).toBeNull();
    expect(batch.finishedAt).not.toBeNull();
    expect(batch.canPause).toBe(false);
    expect(batch.canCancel).toBe(false);
    expect(batch.items.map((item) => item.status)).toEqual(['succeeded', 'succeeded', 'succeeded']);
    expect(batch.items.every((item) => item.progress === 100)).toBe(true);
  });

  it('continues after a video fails', async () => {
    const { manager, analyzeCalls } = harness(['bad', 'good'], { fail: new Set(['bad']) });

    const started = await manager.startVideoBatch({ videoIds: ['bad', 'good'] });
    await manager.waitForBatch(started.batch.id);
    const batch = manager.getVideoBatch(started.batch.id);

    expect(analyzeCalls).toEqual(['bad', 'good']);
    expect(batch.status).toBe('completed');
    expect(batch.completed).toBe(1);
    expect(batch.failed).toBe(1);
    expect(batch.items[0]?.status).toBe('failed');
    expect(batch.items[0]?.error).toBe('boom');
    expect(batch.items[1]?.status).toBe('succeeded');
  });

  it('pauses between videos and resumes on request', async () => {
    const { getVideo, setStatus } = harness(['a', 'b']);
    const calls: string[] = [];
    const gates: Array<() => void> = [];
    const gated = createVideoBatchManager({
      analyze: async (id) => {
        calls.push(id);
        await new Promise<void>((resolve) => gates.push(resolve));
        setStatus(id, 'succeeded', { analysisStage: 'ready', analysisProgress: 100 });
      },
      queue: async (id) => setStatus(id, 'queued'),
      getVideo,
      importFolder: async () => ({ videoIds: [], imported: 0, duplicates: 0, skipped: 0 }),
      isVideoFile: (name) => name.endsWith('.mp4'),
      sleep: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
    });

    const started = await gated.startVideoBatch({ videoIds: ['a', 'b'] });
    await waitFor(() => calls.length === 1);

    const paused = gated.pauseVideoBatch(started.batch.id);
    expect(paused.status).toBe('paused');
    expect(paused.canPause).toBe(false);
    expect(paused.canResume).toBe(true);
    expect(paused.canCancel).toBe(true);

    gates.shift()?.();
    await waitFor(() => gated.getVideoBatch(started.batch.id).items[0]?.status === 'succeeded');
    expect(calls).toEqual(['a']);

    gated.resumeVideoBatch(started.batch.id);
    await waitFor(() => calls.length === 2);
    gates.shift()?.();
    await gated.waitForBatch(started.batch.id);

    const batch = gated.getVideoBatch(started.batch.id);
    expect(calls).toEqual(['a', 'b']);
    expect(batch.status).toBe('completed');
    expect(batch.completed).toBe(2);
  });

  it('cancels the active video and skips the remaining ones', async () => {
    const { getVideo, setStatus } = harness(['a', 'b']);
    const calls: string[] = [];
    const abortable = createVideoBatchManager({
      analyze: (id, signal) =>
        new Promise<void>((resolve) => {
          calls.push(id);
          setStatus(id, 'running', { analysisStage: 'scenes', analysisProgress: 10 });
          const onAbort = () => {
            setStatus(id, 'cancelled', {
              analysisStage: 'cancelled',
              analysisError: 'analysis cancelled',
            });
            resolve();
          };
          if (signal.aborted) {
            onAbort();
          } else {
            signal.addEventListener('abort', onAbort, { once: true });
          }
        }),
      queue: async (id) => setStatus(id, 'queued'),
      getVideo,
      importFolder: async () => ({ videoIds: [], imported: 0, duplicates: 0, skipped: 0 }),
      isVideoFile: (name) => name.endsWith('.mp4'),
      sleep: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
    });

    const started = await abortable.startVideoBatch({ videoIds: ['a', 'b'] });
    await waitFor(() => calls.length === 1);

    const cancelled = abortable.cancelVideoBatch(started.batch.id);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.canCancel).toBe(false);
    expect(cancelled.currentVideoId).toBeNull();

    await abortable.waitForBatch(started.batch.id);
    const batch = abortable.getVideoBatch(started.batch.id);

    expect(calls).toEqual(['a']);
    expect(batch.items[0]?.status).toBe('cancelled');
    expect(batch.items[1]?.status).toBe('skipped');
    expect(batch.skipped).toBe(1);
    expect(batch.finishedAt).not.toBeNull();
  });

  it('retries only the failed videos as a new batch', async () => {
    const { getVideo, setStatus } = harness(['a', 'b']);
    const attempts = new Map<string, number>();
    const retrying = createVideoBatchManager({
      analyze: async (id) => {
        const attempt = (attempts.get(id) ?? 0) + 1;
        attempts.set(id, attempt);
        if (id === 'a' && attempt === 1) {
          setStatus(id, 'failed', { analysisStage: 'failed', analysisError: 'boom' });
          throw new Error('boom');
        }
        setStatus(id, 'succeeded', { analysisStage: 'ready', analysisProgress: 100 });
      },
      queue: async (id) => setStatus(id, 'queued'),
      getVideo,
      importFolder: async () => ({ videoIds: [], imported: 0, duplicates: 0, skipped: 0 }),
      isVideoFile: (name) => name.endsWith('.mp4'),
      sleep: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
    });

    const first = await retrying.startVideoBatch({ videoIds: ['a', 'b'] });
    await retrying.waitForBatch(first.batch.id);
    expect(retrying.getVideoBatch(first.batch.id).failed).toBe(1);

    const retried = await retrying.retryFailedVideoBatch(first.batch.id);
    expect(retried.batch.id).not.toBe(first.batch.id);
    expect(retried.batch.total).toBe(1);
    expect(retried.batch.items.map((item) => item.videoId)).toEqual(['a']);
    expect(retrying.listVideoBatches()[0]?.id).toBe(retried.batch.id);

    await retrying.waitForBatch(retried.batch.id);
    const after = retrying.getVideoBatch(retried.batch.id);
    expect(after.status).toBe('completed');
    expect(after.completed).toBe(1);
    expect(after.items[0]?.status).toBe('succeeded');
    expect(attempts.get('a')).toBe(2);
  });

  it('imports a folder recursively, counts outcomes and skips import errors', async () => {
    const { getVideo, setStatus } = harness(['va', 'vc', 'vd']);
    const folder = createVideoBatchManager({
      analyze: async (id) => {
        setStatus(id, 'succeeded', { analysisStage: 'ready', analysisProgress: 100 });
      },
      queue: async (id) => setStatus(id, 'queued'),
      getVideo,
      browse: async (_rootId, path) => {
        if (path === '') {
          return listing([
            entry('a.mp4', 'file'),
            entry('notes.txt', 'file'),
            entry('bad.mp4', 'file'),
            entry('sub', 'directory'),
          ]);
        }
        if (path === 'sub') {
          return listing([entry('sub/c.mp4', 'file'), entry('sub/deep', 'directory')], {
            path: 'sub',
          });
        }
        if (path === 'sub/deep') {
          return listing([entry('sub/deep/d.mp4', 'file')], { path: 'sub/deep' });
        }
        return listing([], { path });
      },
      importVideo: async ({ path }) => {
        if (path === 'bad.mp4') {
          throw new Error('unreadable');
        }
        if (path === 'sub/c.mp4') {
          return { videoId: 'vc', duplicate: true };
        }
        if (path === 'a.mp4') {
          return { videoId: 'va', duplicate: false };
        }
        return { videoId: 'vd', duplicate: false };
      },
      isVideoFile: (name) => name.endsWith('.mp4'),
      sleep: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
    });

    const started = await folder.startVideoBatch({ rootId: 'root', path: '', recursive: true });
    expect(started.imported).toBe(2);
    expect(started.duplicates).toBe(1);
    expect(started.skipped).toBe(1);
    expect(started.batch.total).toBe(3);
    expect(started.batch.items.map((item) => item.videoId)).toEqual(['va', 'vc', 'vd']);

    await folder.waitForBatch(started.batch.id);
    expect(folder.getVideoBatch(started.batch.id).completed).toBe(3);
  });

  it('does not traverse subfolders when recursive is false', async () => {
    const { getVideo, setStatus } = harness(['va']);
    const imported: string[] = [];
    const folder = createVideoBatchManager({
      analyze: async (id) => {
        setStatus(id, 'succeeded', { analysisStage: 'ready', analysisProgress: 100 });
      },
      queue: async (id) => setStatus(id, 'queued'),
      getVideo,
      browse: async (_rootId, path) => {
        if (path === '') {
          return listing([entry('a.mp4', 'file'), entry('sub', 'directory')]);
        }
        return listing([entry('sub/c.mp4', 'file')], { path: 'sub' });
      },
      importVideo: async ({ path }) => {
        imported.push(path);
        return { videoId: 'va', duplicate: false };
      },
      isVideoFile: (name) => name.endsWith('.mp4'),
      sleep: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
    });

    const started = await folder.startVideoBatch({ rootId: 'root', path: '', recursive: false });
    expect(imported).toEqual(['a.mp4']);
    expect(started.imported).toBe(1);
    expect(started.batch.total).toBe(1);

    await folder.waitForBatch(started.batch.id);
  });

  it('pages through folder listings with offsets', async () => {
    const { getVideo, setStatus } = harness(['va', 'vb']);
    const offsets: number[] = [];
    const folder = createVideoBatchManager({
      analyze: async (id) => {
        setStatus(id, 'succeeded', { analysisStage: 'ready', analysisProgress: 100 });
      },
      queue: async (id) => setStatus(id, 'queued'),
      getVideo,
      browse: async (_rootId, path, options) => {
        const offset = options.offset ?? 0;
        offsets.push(offset);
        if (path !== '') {
          return listing([], { path });
        }
        if (offset === 0) {
          return listing([entry('a.mp4', 'file')], { total: 2, hasMore: true });
        }
        return listing([entry('b.mp4', 'file')], { offset, total: 2, hasMore: false });
      },
      importVideo: async ({ path }) => ({
        videoId: path === 'a.mp4' ? 'va' : 'vb',
        duplicate: false,
      }),
      isVideoFile: (name) => name.endsWith('.mp4'),
      sleep: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
    });

    const started = await folder.startVideoBatch({ rootId: 'root', path: '' });

    expect(offsets).toEqual([0, 1]);
    expect(started.batch.items.map((item) => item.videoId)).toEqual(['va', 'vb']);
    await folder.waitForBatch(started.batch.id);
  });
});
