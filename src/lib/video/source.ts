import 'server-only';

import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { getStorage } from '@/lib/storage';

/** A file path ffmpeg/ffprobe can read, plus how to release it afterwards. */
export interface VideoSource {
  path: string;
  /** True when the file was materialised in a temporary directory. */
  temporary: boolean;
  cleanup(): Promise<void>;
}

const SAFE_EXTENSION = /\.[a-z0-9]{1,8}$/i;

/** Keep the key's extension when it looks safe (ffmpeg uses it as a hint). */
function safeExtension(storageKey: string): string {
  const basename = storageKey.slice(storageKey.lastIndexOf('/') + 1);
  const match = SAFE_EXTENSION.exec(basename);
  return match ? match[0].toLowerCase() : '.bin';
}

/**
 * Resolve a stored video to something ffmpeg can open.
 *
 * Local storage hands out its validated absolute path (no copy). Remote storage
 * is streamed into a temp file so the whole object is never buffered in memory.
 * Missing objects surface as ObjectNotFoundError from the provider.
 */
export async function openVideoSource(storageKey: string): Promise<VideoSource> {
  const storage = getStorage();

  const localPath = storage.localPath ? await storage.localPath(storageKey) : null;
  if (localPath) {
    return { path: localPath, temporary: false, cleanup: async () => {} };
  }

  const directory = await mkdtemp(path.join(os.tmpdir(), 'albumforge-video-'));
  const filePath = path.join(directory, `source${safeExtension(storageKey)}`);

  try {
    const input = storage.getStream
      ? await storage.getStream(storageKey)
      : Readable.from([await storage.get(storageKey)]);
    await pipeline(input, createWriteStream(filePath));
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }

  return {
    path: filePath,
    temporary: true,
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}

/** Open a video source, run `work`, then always release the file. */
export async function withVideoSource<T>(
  storageKey: string,
  work: (filePath: string) => Promise<T>,
): Promise<T> {
  const source = await openVideoSource(storageKey);
  try {
    return await work(source.path);
  } finally {
    await source.cleanup();
  }
}
