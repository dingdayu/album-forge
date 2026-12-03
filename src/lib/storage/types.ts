import type { Readable } from 'node:stream';

export class StorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageError';
  }
}

export class ObjectNotFoundError extends StorageError {
  constructor(key: string) {
    super(`object not found: ${key}`);
    this.name = 'ObjectNotFoundError';
  }
}

export interface StoredObject {
  key: string;
  sizeBytes: number;
  contentType: string | null;
  etag: string | null;
  lastModified: string | null;
  metadata: Record<string, string>;
}

/** Inclusive byte range for streamed reads (HTTP Range semantics). */
export interface StreamRange {
  start?: number;
  end?: number;
}

export interface PresignedUpload {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresInSeconds: number;
}

export interface StorageProvider {
  readonly kind: 'local' | 's3';
  check(): Promise<void>;
  put(key: string, data: Uint8Array, contentType?: string): Promise<StoredObject>;
  get(key: string): Promise<Uint8Array>;
  getStream?(key: string, range?: StreamRange): Promise<Readable>;
  /**
   * Absolute, validated path for backends that store objects as local files.
   * Returns null when the object is missing, unsafe, or not locally addressable
   * (remote backends), so callers fall back to `getStream`/`get`.
   */
  localPath?(key: string): Promise<string | null>;
  stat(key: string): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
  createDownloadUrl(key: string, expiresInSeconds?: number): Promise<string | null>;
  createUploadUrl(
    key: string,
    options?: { contentType?: string; expiresInSeconds?: number },
  ): Promise<PresignedUpload | null>;
  close?(): Promise<void>;
}

/**
 * Validate an object key (never a host path) and normalize separators.
 * Keys are server-generated later, but user-supplied names may still reach here.
 */
export function normalizeObjectKey(key: string): string {
  if (typeof key !== 'string' || key.trim() === '') {
    throw new Error('object key must be a non-empty string');
  }
  if (key.includes('\0') || key.includes('\\')) {
    throw new Error('object key contains illegal characters');
  }
  if (key.startsWith('/')) {
    throw new Error('object key must be relative');
  }
  if (key.length > 1024) {
    throw new Error('object key is too long');
  }

  const parts = key.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.some((part) => part === '..')) {
    throw new Error('object key must not traverse upwards');
  }

  const normalized = parts.join('/');
  if (!normalized) {
    throw new Error('object key resolves to an empty path');
  }
  return normalized;
}

export function buildObjectKey(prefix: string, ...parts: string[]): string {
  const cleanedPrefix = prefix.replace(/^\/+|\/+$/g, '');
  const cleanedParts = parts
    .map((part) => part.replace(/^\/+|\/+$/g, ''))
    .filter((part) => part.length > 0);
  if (cleanedParts.length === 0) {
    throw new Error('at least one key part is required');
  }
  return normalizeObjectKey([cleanedPrefix, ...cleanedParts].filter(Boolean).join('/'));
}
