import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { LocalStorageProvider } from '@/lib/storage/local';
import {
  ObjectNotFoundError,
  StorageError,
  buildObjectKey,
  normalizeObjectKey,
} from '@/lib/storage/types';

const cleanup: string[] = [];

async function tempDir(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), prefix));
  cleanup.push(directory);
  return directory;
}

async function collect(stream: AsyncIterable<Uint8Array>): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

afterEach(async () => {
  await Promise.all(
    cleanup.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('object keys', () => {
  it.each(['', '  ', '../x', '/etc/passwd', 'a/../../b', 'a\\b', 'a\0b'])('rejects %j', (key) => {
    expect(() => normalizeObjectKey(key)).toThrow();
  });

  it('builds namespaced keys', () => {
    expect(buildObjectKey('albumforge', 'assets', '2026', 'a.jpg')).toBe(
      'albumforge/assets/2026/a.jpg',
    );
  });
});

describe('LocalStorageProvider', () => {
  it('round-trips objects and deletes them', async () => {
    const root = await tempDir('af-storage-');
    const storage = new LocalStorageProvider(path.join(root, 'objects'));

    const stored = await storage.put(
      'assets/2026/a.jpg',
      new TextEncoder().encode('jpeg'),
      'image/jpeg',
    );
    expect(stored.key).toBe('assets/2026/a.jpg');
    expect(stored.sizeBytes).toBe(4);

    const bytes = await storage.get('assets/2026/a.jpg');
    expect(new TextDecoder().decode(bytes)).toBe('jpeg');

    const stat = await storage.stat('assets/2026/a.jpg');
    expect(stat?.sizeBytes).toBe(4);
    expect(stat?.contentType).toBeNull();

    await storage.check();
    await storage.delete('assets/2026/a.jpg');
    expect(await storage.stat('assets/2026/a.jpg')).toBeNull();
    await expect(storage.get('assets/2026/a.jpg')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });

  it('does not leave temporary files behind', async () => {
    const root = await tempDir('af-storage-');
    const storage = new LocalStorageProvider(root);
    await storage.put('a/b/c.jpg', new Uint8Array(1024));

    const files = await readdir(path.join(root, 'a', 'b'));
    expect(files).toEqual(['c.jpg']);
  });

  it('treats delete as idempotent', async () => {
    const root = await tempDir('af-storage-');
    const storage = new LocalStorageProvider(root);
    await expect(storage.delete('missing.jpg')).resolves.toBeUndefined();
  });

  it('blocks writes through a symlinked directory', async () => {
    const root = await tempDir('af-storage-');
    const outside = await tempDir('af-outside-');
    await mkdir(root, { recursive: true });
    await symlink(outside, path.join(root, 'link'), 'dir');
    const storage = new LocalStorageProvider(root);

    await expect(storage.put('link/evil.jpg', new Uint8Array([1]))).rejects.toBeInstanceOf(
      StorageError,
    );
  });

  it('blocks reads through a symlinked file', async () => {
    const root = await tempDir('af-storage-');
    const outside = await tempDir('af-outside-');
    const secret = path.join(outside, 'secret.txt');
    await writeFile(secret, 'secret');
    await symlink(secret, path.join(root, 'secret.txt'));
    const storage = new LocalStorageProvider(root);

    await expect(storage.get('secret.txt')).rejects.toBeInstanceOf(StorageError);
  });

  it('fails health checks when the root disappears', async () => {
    const root = await tempDir('af-storage-');
    const objects = path.join(root, 'objects');
    await mkdir(objects, { recursive: true });
    const storage = new LocalStorageProvider(objects);
    await storage.check();
    await rm(objects, { recursive: true, force: true });

    await expect(storage.check()).rejects.toBeInstanceOf(StorageError);
  });

  it('streams full objects and inclusive byte ranges', async () => {
    const root = await tempDir('af-storage-');
    const storage = new LocalStorageProvider(root);
    await storage.put('videos/a.mp4', new TextEncoder().encode('0123456789'), 'video/mp4');

    expect(await collect(await storage.getStream('videos/a.mp4'))).toBe('0123456789');
    expect(await collect(await storage.getStream('videos/a.mp4', { start: 2, end: 5 }))).toBe(
      '2345',
    );
    expect(await collect(await storage.getStream('videos/a.mp4', { start: 7 }))).toBe('789');
  });

  it('returns null for presigned URLs on local storage', async () => {
    const root = await tempDir('af-storage-');
    const storage = new LocalStorageProvider(root);
    expect(await storage.createDownloadUrl()).toBeNull();
    expect(await storage.createUploadUrl()).toBeNull();
  });
});
