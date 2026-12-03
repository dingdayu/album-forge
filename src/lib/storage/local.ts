import 'server-only';

import { randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import {
  access,
  mkdir,
  readFile,
  realpath,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';

import { expandHomePath, isPathWithin } from '@/lib/fs/paths';
import {
  ObjectNotFoundError,
  StorageError,
  type PresignedUpload,
  type StorageProvider,
  type StoredObject,
  type StreamRange,
  normalizeObjectKey,
} from '@/lib/storage/types';

/**
 * Local disk storage (the default self-hosted backend).
 *
 * Keys are resolved under one configured root; writes are atomic (temp file +
 * rename) and parent directories are checked after symlink resolution so a
 * symlink inside the root cannot redirect writes outside it.
 */
export class LocalStorageProvider implements StorageProvider {
  readonly kind = 'local' as const;
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(expandHomePath(root));
  }

  private async ensureRoot(): Promise<string> {
    try {
      await mkdir(this.root, { recursive: true });
      return await realpath(this.root);
    } catch (error) {
      throw new StorageError(
        `cannot prepare local storage root: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  private resolveKey(key: string): { fullPath: string; normalized: string } {
    const normalized = normalizeObjectKey(key);
    const fullPath = path.resolve(this.root, normalized);
    if (!isPathWithin(fullPath, this.root)) {
      throw new StorageError('object key escapes the storage root');
    }
    return { fullPath, normalized };
  }

  /**
   * Resolve a key to its real on-disk path, rejecting symlinks that leave the
   * root. Raw filesystem errors (e.g. ENOENT) are left to the caller to map.
   */
  private async realObjectPath(key: string): Promise<{ realFile: string; normalized: string }> {
    const { fullPath, normalized } = this.resolveKey(key);
    const root = await this.ensureRoot();
    const realFile = await realpath(fullPath);
    if (!isPathWithin(realFile, root)) {
      throw new StorageError('object path escapes the storage root through a symlink');
    }
    return { realFile, normalized };
  }

  async check(): Promise<void> {
    let root: string;
    try {
      const info = await stat(this.root);
      if (!info.isDirectory()) {
        throw new Error('not a directory');
      }
      root = await realpath(this.root);
      await access(root, constants.W_OK);
    } catch (error) {
      throw new StorageError(
        `local storage root is unavailable: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }

    try {
      const probe = path.join(root, `.health-${randomUUID()}.tmp`);
      await writeFile(probe, 'ok', { flag: 'wx' });
      await unlink(probe);
    } catch (error) {
      throw new StorageError(
        `local storage root is not writable: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async put(key: string, data: Uint8Array, contentType?: string): Promise<StoredObject> {
    const { fullPath, normalized } = this.resolveKey(key);
    const directory = path.dirname(fullPath);
    const root = await this.ensureRoot();

    try {
      await mkdir(directory, { recursive: true });
      const realDirectory = await realpath(directory);
      if (!isPathWithin(realDirectory, root)) {
        throw new StorageError('object key escapes the storage root through a symlink');
      }

      const temp = path.join(realDirectory, `.upload-${randomUUID()}.tmp`);
      await writeFile(temp, data, { flag: 'wx' });
      try {
        await rename(temp, fullPath);
      } catch (error) {
        await unlink(temp).catch(() => undefined);
        throw error;
      }

      const info = await stat(fullPath);
      return {
        key: normalized,
        sizeBytes: info.size,
        contentType: contentType ?? null,
        etag: `${info.mtimeMs.toString(16)}-${info.size.toString(16)}`,
        lastModified: info.mtime.toISOString(),
        metadata: {},
      };
    } catch (error) {
      if (error instanceof StorageError) {
        throw error;
      }
      throw new StorageError(
        `failed to write object ${normalized}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async get(key: string): Promise<Uint8Array> {
    const { normalized } = this.resolveKey(key);
    try {
      const { realFile } = await this.realObjectPath(key);
      return await readFile(realFile);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ObjectNotFoundError(normalized);
      }
      if (error instanceof StorageError) {
        throw error;
      }
      throw new StorageError(
        `failed to read object ${normalized}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async getStream(key: string, range?: StreamRange): Promise<Readable> {
    const { normalized } = this.resolveKey(key);
    try {
      const { realFile } = await this.realObjectPath(key);
      const info = await stat(realFile);
      if (!info.isFile()) {
        throw new ObjectNotFoundError(normalized);
      }
      return createReadStream(
        realFile,
        range && (range.start !== undefined || range.end !== undefined)
          ? { start: range.start ?? 0, end: range.end }
          : undefined,
      );
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        throw error;
      }
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ObjectNotFoundError(normalized);
      }
      if (error instanceof StorageError) {
        throw error;
      }
      throw new StorageError(
        `failed to stream object ${normalized}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async localPath(key: string): Promise<string | null> {
    const { normalized } = this.resolveKey(key);
    try {
      const { realFile } = await this.realObjectPath(key);
      const info = await stat(realFile);
      return info.isFile() ? realFile : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      if (error instanceof StorageError) {
        return null;
      }
      throw new StorageError(
        `failed to resolve object path ${normalized}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async stat(key: string): Promise<StoredObject | null> {
    const { normalized } = this.resolveKey(key);
    try {
      const { realFile } = await this.realObjectPath(key);
      const info = await stat(realFile);
      if (!info.isFile()) {
        return null;
      }
      return {
        key: normalized,
        sizeBytes: info.size,
        contentType: null,
        etag: `${info.mtimeMs.toString(16)}-${info.size.toString(16)}`,
        lastModified: info.mtime.toISOString(),
        metadata: {},
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      if (error instanceof StorageError) {
        throw error;
      }
      throw new StorageError(
        `failed to stat object ${normalized}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async delete(key: string): Promise<void> {
    const { normalized } = this.resolveKey(key);
    try {
      const { realFile } = await this.realObjectPath(key);
      await unlink(realFile);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return;
      }
      if (error instanceof StorageError) {
        throw error;
      }
      throw new StorageError(
        `failed to delete object ${normalized}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async createDownloadUrl(): Promise<string | null> {
    // Local objects are served by the API (authorization + auditing), not by
    // exposing host paths. The content endpoint arrives in Phase 2.
    return null;
  }

  async createUploadUrl(): Promise<PresignedUpload | null> {
    return null;
  }
}
