import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocalStorageProvider } from '@/lib/storage/local';
import { PrefixedStorageProvider } from '@/lib/storage/prefixed';
import {
  ObjectNotFoundError,
  StorageError,
  type StorageProvider,
  type StoredObject,
} from '@/lib/storage/types';
import { openVideoSource, withVideoSource } from '@/lib/video/source';

const mockState = vi.hoisted(() => ({ storage: null as StorageProvider | null }));

vi.mock('@/lib/storage', () => ({
  getStorage: () => {
    if (!mockState.storage) {
      throw new Error('test storage was not configured');
    }
    return mockState.storage;
  },
}));

/** Remote-shaped provider: streams objects but has no local path. */
class MemoryStorage implements StorageProvider {
  readonly kind = 's3' as const;
  private readonly objects = new Map<string, Uint8Array>();

  constructor(entries: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(entries)) {
      this.objects.set(key, new TextEncoder().encode(value));
    }
  }

  async check(): Promise<void> {}

  async put(key: string, data: Uint8Array): Promise<StoredObject> {
    this.objects.set(key, data);
    return this.describe(key, data);
  }

  async get(key: string): Promise<Uint8Array> {
    const bytes = this.objects.get(key);
    if (!bytes) {
      throw new ObjectNotFoundError(key);
    }
    return bytes;
  }

  async getStream(key: string): Promise<Readable> {
    return Readable.from([await this.get(key)]);
  }

  async stat(key: string): Promise<StoredObject | null> {
    const bytes = this.objects.get(key);
    return bytes ? this.describe(key, bytes) : null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  async createDownloadUrl(): Promise<string | null> {
    return null;
  }

  async createUploadUrl(): Promise<null> {
    return null;
  }

  private describe(key: string, data: Uint8Array): StoredObject {
    return {
      key,
      sizeBytes: data.byteLength,
      contentType: null,
      etag: null,
      lastModified: null,
      metadata: {},
    };
  }
}

const cleanup: string[] = [];

async function tempDir(prefix = 'af-video-source-'): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  cleanup.push(directory);
  return directory;
}

afterEach(async () => {
  mockState.storage = null;
  await Promise.all(cleanup.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('LocalStorageProvider.localPath', () => {
  it('returns a validated absolute path whose content matches the object', async () => {
    const root = await tempDir();
    const storage = new LocalStorageProvider(path.join(root, 'objects'));
    const key = 'videos/v1/original.mp4';
    await storage.put(key, new TextEncoder().encode('video-bytes'));

    const resolved = await storage.localPath(key);
    expect(resolved).not.toBeNull();

    const rootReal = await realpath(path.join(root, 'objects'));
    expect(resolved!.startsWith(`${rootReal}${path.sep}`)).toBe(true);
    expect(new TextDecoder().decode(await readFile(resolved!))).toBe('video-bytes');
  });

  it('returns null for a missing object while get throws ObjectNotFoundError', async () => {
    const root = await tempDir();
    const storage = new LocalStorageProvider(root);

    expect(await storage.localPath('videos/missing.mp4')).toBeNull();
    await expect(storage.get('videos/missing.mp4')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });

  it('returns null for a symlink that escapes the root', async () => {
    const root = await tempDir();
    const outside = await tempDir('af-video-outside-');
    const secret = path.join(outside, 'secret.mp4');
    await writeFile(secret, 'secret');
    await symlink(secret, path.join(root, 'escape.mp4'));
    const storage = new LocalStorageProvider(root);

    expect(await storage.localPath('escape.mp4')).toBeNull();
    await expect(storage.getStream('escape.mp4')).rejects.toBeInstanceOf(StorageError);
  });
});

describe('openVideoSource', () => {
  it('passes local objects through without copying or deleting them', async () => {
    const root = await tempDir();
    const storage = new LocalStorageProvider(root);
    const key = 'videos/v1/original.mov';
    await storage.put(key, new TextEncoder().encode('local-video'));
    mockState.storage = storage;

    const source = await openVideoSource(key);
    expect(source.temporary).toBe(false);
    expect(source.path).toBe(await storage.localPath(key));

    await source.cleanup();
    expect(await storage.stat(key)).not.toBeNull();

    const contents = await withVideoSource(key, (filePath) => readFile(filePath, 'utf8'));
    expect(contents).toBe('local-video');
    expect(await storage.stat(key)).not.toBeNull();
  });

  it('streams remote objects into a temporary file that keeps the extension', async () => {
    mockState.storage = new MemoryStorage({ 'videos/v1/original.mp4': 'remote-video' });

    const source = await openVideoSource('videos/v1/original.mp4');
    const directory = path.dirname(source.path);
    try {
      expect(source.temporary).toBe(true);
      expect(existsSync(directory)).toBe(true);
      expect(path.basename(source.path)).toBe('source.mp4');
      expect(await readFile(source.path, 'utf8')).toBe('remote-video');
    } finally {
      await source.cleanup();
    }
    expect(existsSync(directory)).toBe(false);
  });

  it('falls back to .bin for keys without a safe extension', async () => {
    mockState.storage = new MemoryStorage({ 'videos/blob': 'raw' });

    const source = await openVideoSource('videos/blob');
    try {
      expect(path.basename(source.path)).toBe('source.bin');
    } finally {
      await source.cleanup();
    }
  });
});

describe('withVideoSource', () => {
  it('removes the temporary file after the callback succeeds', async () => {
    mockState.storage = new MemoryStorage({ 'videos/v1/a.webm': 'webm' });
    let temporaryPath = '';

    const result = await withVideoSource('videos/v1/a.webm', async (filePath) => {
      temporaryPath = filePath;
      expect(existsSync(filePath)).toBe(true);
      return readFile(filePath, 'utf8');
    });

    expect(result).toBe('webm');
    expect(temporaryPath).not.toBe('');
    expect(existsSync(path.dirname(temporaryPath))).toBe(false);
  });

  it('removes the temporary file when the callback throws', async () => {
    mockState.storage = new MemoryStorage({ 'videos/v1/a.mkv': 'mkv' });
    let temporaryPath = '';

    await expect(
      withVideoSource('videos/v1/a.mkv', async (filePath) => {
        temporaryPath = filePath;
        throw new Error('frame extraction failed');
      }),
    ).rejects.toThrow('frame extraction failed');

    expect(temporaryPath).not.toBe('');
    expect(existsSync(path.dirname(temporaryPath))).toBe(false);
  });

  it('surfaces missing remote objects as ObjectNotFoundError', async () => {
    mockState.storage = new MemoryStorage();
    await expect(openVideoSource('videos/missing.mp4')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });
});

describe('PrefixedStorageProvider.localPath', () => {
  it('maps logical keys to the physical prefixed file inside the root', async () => {
    const root = await tempDir();
    const storage = new PrefixedStorageProvider(new LocalStorageProvider(root), 'albumforge');
    await storage.put('videos/v1/original.mp4', new TextEncoder().encode('prefixed'));

    const resolved = await storage.localPath('videos/v1/original.mp4');
    const rootReal = await realpath(root);
    expect(resolved).toBe(path.join(rootReal, 'albumforge', 'videos', 'v1', 'original.mp4'));
    expect(resolved!.startsWith(`${rootReal}${path.sep}`)).toBe(true);
    expect(await readFile(resolved!, 'utf8')).toBe('prefixed');

    expect(await storage.localPath('videos/v1/missing.mp4')).toBeNull();
  });
});
