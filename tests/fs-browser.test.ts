import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { FilesystemRootConfig } from '@/lib/config/env';
import { FilesystemBrowser, normalizeRelativePath } from '@/lib/fs/browser';

const cleanup: string[] = [];

async function tempDir(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), prefix));
  cleanup.push(directory);
  return directory;
}

async function fixture() {
  const root = await tempDir('af-photos-');
  await mkdir(path.join(root, '2024'));
  await writeFile(path.join(root, '2024', 'a.jpg'), 'a'.repeat(10));
  await writeFile(path.join(root, '2024', 'notes.txt'), 'notes');
  await writeFile(path.join(root, 'b.png'), 'b'.repeat(20));
  await writeFile(path.join(root, 'c.webp'), 'c'.repeat(5));

  const roots: FilesystemRootConfig[] = [
    { id: 'photos', label: 'Test Photos', path: root, readOnly: true },
  ];
  return { root, browser: new FilesystemBrowser(roots) };
}

afterEach(async () => {
  await Promise.all(
    cleanup.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('normalizeRelativePath', () => {
  it('normalizes nested paths', () => {
    expect(normalizeRelativePath('')).toBe('');
    expect(normalizeRelativePath('.')).toBe('');
    expect(normalizeRelativePath('2024/raw')).toBe('2024/raw');
    expect(normalizeRelativePath('./2024//raw/')).toBe('2024/raw');
  });

  it.each(['../etc/passwd', '2024/../../etc', '/etc', '..\\windows', 'a\0b'])(
    'rejects %j',
    (value) => {
      expect(() => normalizeRelativePath(value)).toThrow();
    },
  );
});

describe('FilesystemBrowser', () => {
  it('lists directories first and filters to images', async () => {
    const { browser } = await fixture();
    const result = await browser.browse('photos', '', { imagesOnly: true });

    expect(result.entries.map((entry) => entry.name)).toEqual(['2024', 'b.png', 'c.webp']);
    expect(result.entries[0]?.kind).toBe('directory');
    expect(result.entries[1]?.isImage).toBe(true);
    expect(result.parent).toBeNull();
    expect(result.total).toBe(3);
  });

  it('sorts and paginates deterministically', async () => {
    const { browser } = await fixture();
    const bySize = await browser.browse('photos', '', { sort: 'size', order: 'desc' });
    expect(bySize.entries.map((entry) => entry.name)).toEqual(['2024', 'b.png', 'c.webp']);

    const page = await browser.browse('photos', '', { limit: 1, offset: 1 });
    expect(page.entries).toHaveLength(1);
    expect(page.offset).toBe(1);
    expect(page.hasMore).toBe(true);
  });

  it('browses a nested directory with unicode names', async () => {
    const { root, browser } = await fixture();
    await mkdir(path.join(root, '2024 · Summer'));
    await writeFile(path.join(root, '2024 · Summer', 'beach.jpg'), 'x');

    const result = await browser.browse('photos', '2024 · Summer', { imagesOnly: true });
    expect(result.path).toBe('2024 · Summer');
    expect(result.parent).toBe('');
    expect(result.entries.map((entry) => entry.name)).toEqual(['beach.jpg']);
  });

  it('rejects traversal and absolute paths', async () => {
    const { browser } = await fixture();
    await expect(browser.browse('photos', '../')).rejects.toMatchObject({ code: 'bad_request' });
    await expect(browser.browse('photos', '/etc')).rejects.toMatchObject({ code: 'bad_request' });
  });

  it('hides symlinks that escape the root and blocks access through them', async () => {
    const { root, browser } = await fixture();
    const outside = await tempDir('af-outside-');
    await writeFile(path.join(outside, 'secret.jpg'), 'secret');
    await symlink(outside, path.join(root, 'escape'), 'dir');

    const listing = await browser.browse('photos', '');
    expect(listing.entries.map((entry) => entry.name)).not.toContain('escape');
    await expect(browser.browse('photos', 'escape')).rejects.toMatchObject({
      code: 'bad_request',
    });
  });

  it('reports unavailable roots without leaking paths', async () => {
    const root = await tempDir('af-missing-');
    await rm(root, { recursive: true, force: true });
    const browser = new FilesystemBrowser([
      { id: 'photos', label: 'Missing', path: root, readOnly: true },
    ]);

    const roots = await browser.listRoots();
    expect(roots[0]).toEqual({
      id: 'photos',
      label: 'Missing',
      readOnly: true,
      available: false,
    });
    await expect(browser.browse('photos')).rejects.toMatchObject({
      code: 'filesystem_root_unavailable',
    });
  });

  it('returns not found for unknown roots', async () => {
    const { browser } = await fixture();
    await expect(browser.browse('nope')).rejects.toMatchObject({ code: 'not_found' });
  });
});
