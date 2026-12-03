import 'server-only';

import { constants } from 'node:fs';
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import type { DirectoryListing, FilesystemEntry, FilesystemRootInfo } from '@/lib/api-types';
import type { FilesystemRootConfig } from '@/lib/config/env';
import { AppError, BadRequestError, NotFoundError } from '@/lib/errors';
import { logger } from '@/lib/logger';

/**
 * Restricted filesystem browsing.
 *
 * - Clients name a configured root id plus a *relative* POSIX path.
 * - Absolute paths, `..`, NUL bytes and backslashes are rejected.
 * - The resolved real path must stay inside the real root, so symlinks cannot
 *   escape a configured directory.
 * - Browsing is read-only. Imports write through the storage abstraction.
 *
 * A local attacker who can write inside a root could still race a symlink
 * between validation and use; Phase 2 file reads will use O_NOFOLLOW to close
 * that TOCTOU window.
 */

export const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.tif',
  '.tiff',
  '.heic',
  '.heif',
  '.avif',
  '.bmp',
]);

const MAX_RELATIVE_PATH_LENGTH = 4096;
const MAX_PAGE_SIZE = 500;

export type { DirectoryListing, FilesystemEntry, FilesystemRootInfo } from '@/lib/api-types';

export interface BrowseOptions {
  imagesOnly?: boolean;
  includeDirectories?: boolean;
  sort?: 'name' | 'size' | 'modified';
  order?: 'asc' | 'desc';
  offset?: number;
  limit?: number;
}

export function normalizeRelativePath(value: string): string {
  if (value.includes('\0') || value.includes('\\')) {
    throw new BadRequestError('path contains illegal characters', { path: value });
  }
  if (value.length > MAX_RELATIVE_PATH_LENGTH) {
    throw new BadRequestError('path is too long');
  }

  const stripped = value.trim();
  if (stripped === '' || stripped === '.') {
    return '';
  }
  if (stripped.startsWith('/')) {
    throw new BadRequestError('path must be relative', { path: value });
  }

  const parts = stripped.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.some((part) => part === '..')) {
    throw new BadRequestError('path traversal is not allowed', { path: value });
  }

  const normalized = parts.join('/');
  if (normalized.length > MAX_RELATIVE_PATH_LENGTH) {
    throw new BadRequestError('path is too long');
  }
  return normalized;
}

function isWithin(child: string, parent: string): boolean {
  return (
    child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep)
  );
}

function expandHome(input: string): string {
  if (input === '~') {
    return homedir();
  }
  if (input.startsWith('~/')) {
    return path.join(homedir(), input.slice(2));
  }
  return input;
}

async function statOrNull(target: string) {
  try {
    return await stat(target);
  } catch {
    return null;
  }
}

async function realpathOrNull(target: string): Promise<string | null> {
  try {
    return await realpath(target);
  } catch {
    return null;
  }
}

export class FilesystemBrowser {
  private readonly roots: Map<string, FilesystemRootConfig>;

  constructor(roots: FilesystemRootConfig[]) {
    this.roots = new Map(roots.map((root) => [root.id, root]));
  }

  private getRoot(rootId: string): FilesystemRootConfig {
    const root = this.roots.get(rootId);
    if (!root) {
      throw new NotFoundError('filesystem root not found', { root: rootId });
    }
    return root;
  }

  private rootPath(root: FilesystemRootConfig): string {
    return path.resolve(expandHome(root.path));
  }

  async listRoots(): Promise<FilesystemRootInfo[]> {
    return Promise.all(
      [...this.roots.values()].map(async (root) => {
        const info = await statOrNull(this.rootPath(root));
        return {
          id: root.id,
          label: root.label,
          readOnly: root.readOnly,
          available: info?.isDirectory() ?? false,
        };
      }),
    );
  }

  /**
   * Read a file from a configured root for import. The final component is
   * opened with O_NOFOLLOW so a symlink cannot redirect the read outside the
   * real root, even if it was swapped after validation.
   */
  async readFile(
    rootId: string,
    relativePath: string,
    maxBytes: number,
  ): Promise<{ path: string; bytes: Uint8Array; sizeBytes: number }> {
    const root = this.getRoot(rootId);
    const rootPath = this.rootPath(root);
    const normalized = normalizeRelativePath(relativePath);
    if (!normalized) {
      throw new BadRequestError('a file path is required');
    }

    const rootStat = await statOrNull(rootPath);
    if (!rootStat?.isDirectory()) {
      throw new AppError(
        409,
        'filesystem_root_unavailable',
        'the configured filesystem root is not available',
        { root: root.id },
      );
    }

    const realRoot = await realpath(rootPath);
    const lexical = path.resolve(rootPath, normalized);
    if (!isWithin(lexical, rootPath)) {
      throw new BadRequestError('path is outside the configured root');
    }
    const resolved = await realpathOrNull(lexical);
    if (!resolved || !isWithin(resolved, realRoot)) {
      logger.warn({ root: root.id, path: normalized }, 'filesystem.path_escape_blocked');
      throw new BadRequestError('path is outside the configured root');
    }

    const info = await statOrNull(resolved);
    if (!info?.isFile()) {
      throw new BadRequestError('path is not a file', { path: normalized });
    }
    if (info.size > maxBytes) {
      throw new AppError(413, 'file_too_large', 'file exceeds the configured import limit', {
        sizeBytes: info.size,
        maxBytes,
      });
    }

    let handle;
    try {
      handle = await open(
        /*turbopackIgnore: true*/ resolved,
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      const openedStat = await handle.stat();
      if (!openedStat.isFile()) {
        throw new BadRequestError('path is not a regular file', { path: normalized });
      }
      if (openedStat.size > maxBytes) {
        throw new AppError(413, 'file_too_large', 'file exceeds the configured import limit', {
          sizeBytes: openedStat.size,
          maxBytes,
        });
      }
      const bytes = await handle.readFile();
      return { path: normalized, bytes, sizeBytes: bytes.byteLength };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(400, 'file_read_failed', 'the file could not be read safely', {
        path: normalized,
      });
    } finally {
      await handle?.close();
    }
  }

  async browse(
    rootId: string,
    relativePath = '',
    options: BrowseOptions = {},
  ): Promise<DirectoryListing> {
    const root = this.getRoot(rootId);
    const rootPath = this.rootPath(root);
    const normalized = normalizeRelativePath(relativePath);

    const rootStat = await statOrNull(rootPath);
    if (!rootStat?.isDirectory()) {
      throw new AppError(
        409,
        'filesystem_root_unavailable',
        'the configured filesystem root is not available',
        { root: root.id },
      );
    }

    const realRoot = await realpath(rootPath);
    const lexicalTarget = path.resolve(rootPath, normalized);
    if (!isWithin(lexicalTarget, rootPath)) {
      throw new BadRequestError('path is outside the configured root');
    }

    const target = await realpathOrNull(lexicalTarget);
    if (!target) {
      throw new NotFoundError('directory not found', { path: normalized });
    }
    if (!isWithin(target, realRoot)) {
      logger.warn({ root: root.id, path: normalized }, 'filesystem.path_escape_blocked');
      throw new BadRequestError('path is outside the configured root');
    }

    const targetStat = await statOrNull(target);
    if (!targetStat?.isDirectory()) {
      throw new BadRequestError('path is not a directory', { path: normalized });
    }

    const limit = Math.min(Math.max(options.limit ?? 100, 1), MAX_PAGE_SIZE);
    const offset = Math.max(options.offset ?? 0, 0);
    const sort = options.sort ?? 'name';
    const order = options.order ?? 'asc';
    const includeDirectories = options.includeDirectories ?? true;
    const imagesOnly = options.imagesOnly ?? false;

    let dirents;
    try {
      dirents = await readdir(/*turbopackIgnore: true*/ target, { withFileTypes: true });
    } catch (error) {
      throw new AppError(
        403,
        'filesystem_permission_denied',
        'permission denied while reading the directory',
        { path: normalized, cause: error instanceof Error ? error.name : 'unknown' },
      );
    }

    const entries: FilesystemEntry[] = [];
    for (const dirent of dirents) {
      const entry = await this.entryInfo(realRoot, target, normalized, dirent.name);
      if (!entry) {
        continue;
      }
      if (entry.kind === 'directory' && !includeDirectories) {
        continue;
      }
      if (entry.kind === 'file' && imagesOnly && !entry.isImage) {
        continue;
      }
      entries.push(entry);
    }

    entries.sort((a, b) => {
      if (a.kind !== b.kind) {
        return a.kind === 'directory' ? -1 : 1;
      }
      const compared =
        sort === 'size'
          ? (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0)
          : sort === 'modified'
            ? (a.modifiedAt ?? '').localeCompare(b.modifiedAt ?? '')
            : a.name.toLocaleLowerCase().localeCompare(b.name.toLocaleLowerCase());
      return order === 'asc' ? compared : -compared;
    });

    const total = entries.length;
    const page = entries.slice(offset, offset + limit);

    return {
      root: {
        id: root.id,
        label: root.label,
        readOnly: root.readOnly,
        available: true,
      },
      path: normalized,
      parent: parentPath(normalized),
      entries: page,
      total,
      offset,
      limit,
      hasMore: offset + page.length < total,
    };
  }

  private async entryInfo(
    realRoot: string,
    directory: string,
    parent: string,
    name: string,
  ): Promise<FilesystemEntry | null> {
    const entryPath = path.join(directory, name);

    let linkStat;
    try {
      linkStat = await lstat(entryPath);
    } catch {
      return null;
    }
    const isSymlink = linkStat.isSymbolicLink();

    if (isSymlink) {
      const resolved = await realpathOrNull(entryPath);
      if (!resolved || !isWithin(resolved, realRoot)) {
        logger.warn({ name, parent }, 'filesystem.symlink_escape_hidden');
        return null;
      }
    }

    let stats;
    try {
      stats = await stat(entryPath);
    } catch {
      return null;
    }

    const kind = stats.isDirectory() ? 'directory' : stats.isFile() ? 'file' : null;
    if (!kind) {
      return null;
    }

    const extension = kind === 'file' ? path.extname(name).toLowerCase() : '';
    return {
      name,
      path: parent ? `${parent}/${name}` : name,
      kind,
      isImage: kind === 'file' && IMAGE_EXTENSIONS.has(extension),
      sizeBytes: kind === 'file' ? stats.size : null,
      modifiedAt: stats.mtime.toISOString(),
      extension: extension ? extension.slice(1) : null,
      isSymlink,
    };
  }
}

function parentPath(value: string): string | null {
  if (!value) {
    return null;
  }
  const parent = path.posix.dirname(value);
  return parent === '.' ? '' : parent;
}
