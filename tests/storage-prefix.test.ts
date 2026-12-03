import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { LocalStorageProvider } from '@/lib/storage/local';
import { PrefixedStorageProvider } from '@/lib/storage/prefixed';

const cleanup: string[] = [];

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'af-prefix-'));
  cleanup.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('PrefixedStorageProvider', () => {
  it('stores under the namespace but exposes logical keys', async () => {
    const root = await tempDir();
    const storage = new PrefixedStorageProvider(new LocalStorageProvider(root), 'albumforge');

    const stored = await storage.put('assets/2026/a.jpg', new Uint8Array([1, 2, 3]));
    expect(stored.key).toBe('assets/2026/a.jpg');

    const physical = await readFile(path.join(root, 'albumforge', 'assets', '2026', 'a.jpg'));
    expect([...physical]).toEqual([1, 2, 3]);

    const stat = await storage.stat('assets/2026/a.jpg');
    expect(stat?.key).toBe('assets/2026/a.jpg');
    expect([...(await storage.get('assets/2026/a.jpg'))]).toEqual([1, 2, 3]);

    await storage.delete('assets/2026/a.jpg');
    expect(await storage.stat('assets/2026/a.jpg')).toBeNull();
  });
});
