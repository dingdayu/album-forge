import 'server-only';

import { Readable } from 'node:stream';

import {
  buildObjectKey,
  type PresignedUpload,
  type StorageProvider,
  type StoredObject,
  type StreamRange,
} from '@/lib/storage/types';

/**
 * Applies `STORAGE_KEY_PREFIX` without leaking the namespace into callers.
 *
 * Callers use logical keys (e.g. `assets/<uuid>.jpg`); the provider prepends the
 * configured prefix for the physical object store and strips it again from
 * returned metadata. This keeps keys stable if the bucket layout changes.
 */
export class PrefixedStorageProvider implements StorageProvider {
  readonly kind: StorageProvider['kind'];
  private readonly prefix: string;

  constructor(
    private readonly inner: StorageProvider,
    prefix: string,
  ) {
    this.kind = inner.kind;
    this.prefix = prefix.replace(/^\/+|\/+$/g, '');
    if (!this.prefix) {
      throw new Error('PrefixedStorageProvider requires a non-empty prefix');
    }
  }

  private physicalKey(key: string): string {
    return buildObjectKey(this.prefix, key);
  }

  private logicalKey(key: string): string {
    return key.startsWith(`${this.prefix}/`) ? key.slice(this.prefix.length + 1) : key;
  }

  private logicalObject(object: StoredObject): StoredObject {
    return { ...object, key: this.logicalKey(object.key) };
  }

  check(): Promise<void> {
    return this.inner.check();
  }

  async put(key: string, data: Uint8Array, contentType?: string): Promise<StoredObject> {
    const stored = await this.inner.put(this.physicalKey(key), data, contentType);
    return this.logicalObject(stored);
  }

  get(key: string): Promise<Uint8Array> {
    return this.inner.get(this.physicalKey(key));
  }

  getStream(key: string, range?: StreamRange): Promise<Readable> {
    const physical = this.physicalKey(key);
    if (this.inner.getStream) {
      return this.inner.getStream(physical, range);
    }
    return this.inner.get(physical).then((bytes) => Readable.from([bytes]));
  }

  localPath(key: string): Promise<string | null> {
    if (!this.inner.localPath) {
      return Promise.resolve(null);
    }
    return this.inner.localPath(this.physicalKey(key));
  }

  async stat(key: string): Promise<StoredObject | null> {
    const stored = await this.inner.stat(this.physicalKey(key));
    return stored ? this.logicalObject(stored) : null;
  }

  delete(key: string): Promise<void> {
    return this.inner.delete(this.physicalKey(key));
  }

  createDownloadUrl(key: string, expiresInSeconds?: number): Promise<string | null> {
    return this.inner.createDownloadUrl(this.physicalKey(key), expiresInSeconds);
  }

  createUploadUrl(
    key: string,
    options?: { contentType?: string; expiresInSeconds?: number },
  ): Promise<PresignedUpload | null> {
    return this.inner.createUploadUrl(this.physicalKey(key), options);
  }

  close(): Promise<void> {
    return this.inner.close ? this.inner.close() : Promise.resolve();
  }
}
