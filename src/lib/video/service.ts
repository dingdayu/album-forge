import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import path from 'node:path';

import { env } from '@/lib/config/env';
import { AppError, NotFoundError, errorMessage } from '@/lib/errors';
import { getFilesystemBrowser } from '@/lib/fs';
import { getStorage } from '@/lib/storage';
import { ObjectNotFoundError } from '@/lib/storage/types';
import {
  findVideoByChecksum,
  getVideoRow,
  getVideoStorageRow,
  listVideoRows,
  createVideoRecord,
  countVideos,
} from './repository';
import { extractFrameJpeg, makePosterJpeg, probeVideoFile, withVideoBytesTempFile } from './probe';
import { withVideoSource } from './source';
import type {
  VideoDetail,
  VideoFrameImportResponse,
  VideoImportResponse,
  VideoListResponse,
} from './types';
import { importPhoto } from '@/lib/assets/service';

const VIDEO_EXTENSIONS = new Map<string, string>([
  ['.mp4', 'video/mp4'],
  ['.m4v', 'video/x-m4v'],
  ['.mov', 'video/quicktime'],
  ['.webm', 'video/webm'],
  ['.mkv', 'video/x-matroska'],
  ['.avi', 'video/x-msvideo'],
]);

export function videoMimeType(filename: string, provided?: string | null): string | null {
  if (provided && provided.startsWith('video/')) {
    return provided;
  }
  return VIDEO_EXTENSIONS.get(path.extname(filename).toLowerCase()) ?? null;
}

export function isVideoFilename(filename: string): boolean {
  return VIDEO_EXTENSIONS.has(path.extname(filename).toLowerCase());
}

function maxVideoBytes(): number {
  return env.MAX_VIDEO_MB * 1024 * 1024;
}

function checksum(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function extensionFor(filename: string, mimeType: string): string {
  const byName = path.extname(filename).toLowerCase();
  if (VIDEO_EXTENSIONS.has(byName)) return byName;
  const byMime = [...VIDEO_EXTENSIONS.entries()].find(([, mime]) => mime === mimeType)?.[0];
  return byMime ?? '.bin';
}

export interface ImportVideoInput {
  filename: string;
  bytes: Uint8Array;
  mimeType?: string | null;
  sourceType: 'upload' | 'filesystem' | 'external';
  sourceRef?: Record<string, unknown> | null;
  allowDuplicate?: boolean;
}

export async function importVideo(input: ImportVideoInput): Promise<VideoImportResponse> {
  if (input.bytes.byteLength === 0) {
    throw new AppError(400, 'empty_video', 'the video file is empty');
  }
  if (input.bytes.byteLength > maxVideoBytes()) {
    throw new AppError(413, 'video_too_large', 'the video exceeds the configured limit', {
      maxBytes: maxVideoBytes(),
    });
  }
  const mimeType = videoMimeType(input.filename, input.mimeType);
  if (!mimeType) {
    throw new AppError(415, 'unsupported_video', 'unsupported video format');
  }

  const digest = checksum(input.bytes);
  if (!input.allowDuplicate) {
    const existing = await findVideoByChecksum(digest);
    if (existing) {
      return { video: existing, duplicate: true };
    }
  }

  const probe = await withVideoBytesTempFile(input.bytes, async (filePath) => {
    const metadata = await probeVideoFile(filePath);
    const poster = await makePosterJpeg(filePath, metadata.durationMs);
    return { metadata, poster };
  });

  const videoId = randomUUID();
  const extension = extensionFor(input.filename, mimeType);
  const storageKey = `videos/${videoId}/original${extension}`;
  const posterKey = `videos/${videoId}/poster.jpg`;
  const storage = getStorage();

  try {
    await storage.put(storageKey, input.bytes, mimeType);
    await storage.put(posterKey, probe.poster, 'image/jpeg');
    await createVideoRecord({
      id: videoId,
      storageBackend: storage.kind,
      storageKey,
      originalFilename: input.filename.slice(0, 512) || 'video',
      mimeType,
      fileSizeBytes: input.bytes.byteLength,
      checksumSha256: digest,
      sourceType: input.sourceType,
      sourceRef: input.sourceRef ?? null,
      durationMs: probe.metadata.durationMs,
      widthPx: probe.metadata.widthPx,
      heightPx: probe.metadata.heightPx,
      fps: probe.metadata.fps,
      codec: probe.metadata.codec,
      rotation: probe.metadata.rotation,
      hasAudio: probe.metadata.hasAudio,
      posterKey,
      analysisStatus: 'pending',
      analysisProgress: 0,
      importedAt: new Date(),
    });
  } catch (error) {
    await Promise.all([
      storage.delete(storageKey).catch(() => undefined),
      storage.delete(posterKey).catch(() => undefined),
    ]);
    if (error instanceof AppError) throw error;
    throw new AppError(500, 'video_import_failed', 'the video could not be imported', {
      reason: errorMessage(error),
    });
  }

  const video = await getVideo(videoId);
  return { video, duplicate: false };
}

export async function importVideoFromRoot(
  rootId: string,
  relativePath: string,
  allowDuplicate = false,
): Promise<VideoImportResponse> {
  const file = await getFilesystemBrowser().readFile(rootId, relativePath, maxVideoBytes());
  return importVideo({
    filename: path.posix.basename(file.path),
    bytes: file.bytes,
    sourceType: 'filesystem',
    sourceRef: { root: rootId, path: file.path },
    allowDuplicate,
  });
}

export async function importVideoFrames(
  id: string,
  timestampsMs: readonly number[],
): Promise<VideoFrameImportResponse> {
  const video = await getVideo(id);
  const row = await getVideoStorageRow(id);
  if (!row) {
    throw new NotFoundError('video not found', { videoId: id });
  }
  const assets: VideoFrameImportResponse['assets'] = [];
  await withVideoSource(row.storageKey, async (filePath) => {
    for (const rawTimestamp of timestampsMs) {
      const timestampMs = Math.max(0, Math.min(video.durationMs, Math.round(rawTimestamp)));
      const frame = await extractFrameJpeg(filePath, timestampMs, { quality: 2 });
      const imported = await importPhoto({
        filename: `${video.filename.replace(/\.[^.]+$/, '')}-${timestampMs}ms.jpg`,
        bytes: frame,
        sourceType: 'external',
        sourceRef: { videoId: id, timestampMs },
        allowDuplicate: false,
      });
      assets.push({
        id: imported.asset.id,
        filename: imported.asset.filename,
        timestampMs,
        duplicate: imported.duplicate,
      });
    }
  });
  return { assets };
}

export async function listVideos(limit = 50, offset = 0): Promise<VideoListResponse> {
  const [items, total] = await Promise.all([
    listVideoRows(Math.min(Math.max(limit, 1), 200), Math.max(offset, 0)),
    countVideos(),
  ]);
  return { items, total };
}

export async function getVideo(id: string): Promise<VideoDetail> {
  const video = await getVideoRow(id);
  if (!video) {
    throw new NotFoundError('video not found', { videoId: id });
  }
  return video;
}

export async function readVideoPoster(id: string): Promise<Uint8Array> {
  const row = await getVideoStorageRow(id);
  if (!row?.posterKey) {
    throw new NotFoundError('video poster not found', { videoId: id });
  }
  try {
    return await getStorage().get(row.posterKey);
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      throw new NotFoundError('video poster not found', { videoId: id });
    }
    throw error;
  }
}

export async function readVideoCandidate(id: string, candidateId: string): Promise<Uint8Array> {
  if (!/^[0-9]+$/.test(candidateId)) {
    throw new NotFoundError('video candidate not found', { videoId: id, candidateId });
  }
  const key = `videos/${id}/candidates/${candidateId}.jpg`;
  try {
    return await getStorage().get(key);
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      throw new NotFoundError('video candidate not found', { videoId: id, candidateId });
    }
    throw error;
  }
}

/**
 * Open a video for an HTTP response without buffering the whole file. Range is
 * inclusive; omitting it streams the full object.
 */
export async function streamVideo(
  id: string,
  range?: { start?: number; end?: number },
): Promise<{ stream: Readable; sizeBytes: number; mimeType: string; filename: string }> {
  const row = await getVideoStorageRow(id);
  if (!row) {
    throw new NotFoundError('video not found', { videoId: id });
  }
  const storage = getStorage();
  try {
    if (storage.getStream) {
      return {
        stream: await storage.getStream(row.storageKey, range),
        sizeBytes: row.fileSizeBytes,
        mimeType: row.mimeType,
        filename: row.filename,
      };
    }
    const bytes = await storage.get(row.storageKey);
    const start = range?.start ?? 0;
    const end = range?.end ?? bytes.byteLength - 1;
    return {
      stream: Readable.from(bytes.subarray(start, end + 1), { objectMode: false }),
      sizeBytes: row.fileSizeBytes,
      mimeType: row.mimeType,
      filename: row.filename,
    };
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      throw new NotFoundError('video not found', { videoId: id });
    }
    throw error;
  }
}

export async function readVideoBytes(id: string): Promise<{
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
}> {
  const row = await getVideoStorageRow(id);
  if (!row) {
    throw new NotFoundError('video not found', { videoId: id });
  }
  try {
    return {
      bytes: await getStorage().get(row.storageKey),
      mimeType: row.mimeType,
      filename: row.filename,
    };
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      throw new NotFoundError('video not found', { videoId: id });
    }
    throw error;
  }
}

/** Extract one frame for preview or accepted output. */
export async function extractVideoFrame(
  id: string,
  timestampMs: number,
  options: { maxDimension?: number; quality?: number } = {},
): Promise<Buffer> {
  const row = await getVideoStorageRow(id);
  if (!row) {
    throw new NotFoundError('video not found', { videoId: id });
  }
  return withVideoSource(row.storageKey, (filePath) =>
    extractFrameJpeg(filePath, timestampMs, options),
  );
}
