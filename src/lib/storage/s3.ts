import 'server-only';

import { Readable } from 'node:stream';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import {
  ObjectNotFoundError,
  StorageError,
  type PresignedUpload,
  type StorageProvider,
  type StoredObject,
  type StreamRange,
  normalizeObjectKey,
} from '@/lib/storage/types';

export interface S3StorageOptions {
  bucket: string;
  region: string;
  endpointUrl?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle: boolean;
  presignExpiresSeconds: number;
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
    if (typeof candidate.name === 'string') {
      return candidate.name;
    }
    if (typeof candidate.$metadata?.httpStatusCode === 'number') {
      return String(candidate.$metadata.httpStatusCode);
    }
  }
  return 'unknown';
}

function isNotFound(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'NotFound' || code === 'NoSuchKey' || code === '404';
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  return String(error);
}

/**
 * S3-compatible storage (RustFS, MinIO, AWS S3, ...).
 *
 * Path-style addressing is the default because self-hosted gateways expect it.
 * Credentials are provided by settings or the standard AWS credential chain and
 * are never logged.
 */
export class S3StorageProvider implements StorageProvider {
  readonly kind = 's3' as const;
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly presignExpiresSeconds: number;

  constructor(options: S3StorageOptions) {
    if (!options.bucket.trim()) {
      throw new StorageError('S3 bucket is not configured');
    }
    this.bucket = options.bucket;
    this.presignExpiresSeconds = options.presignExpiresSeconds;
    this.client = new S3Client({
      region: options.region,
      endpoint: options.endpointUrl || undefined,
      forcePathStyle: options.forcePathStyle,
      credentials:
        options.accessKeyId && options.secretAccessKey
          ? {
              accessKeyId: options.accessKeyId,
              secretAccessKey: options.secretAccessKey,
            }
          : undefined,
    });
  }

  async check(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      throw new StorageError(`S3 bucket '${this.bucket}' is not reachable: ${describe(error)}`);
    }
  }

  async put(key: string, data: Uint8Array, contentType?: string): Promise<StoredObject> {
    const normalized = normalizeObjectKey(key);
    try {
      const response = await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: normalized,
          Body: data,
          ContentType: contentType,
          ContentLength: data.byteLength,
        }),
      );
      return {
        key: normalized,
        sizeBytes: data.byteLength,
        contentType: contentType ?? null,
        etag: response.ETag?.replaceAll('"', '') ?? null,
        lastModified: new Date().toISOString(),
        metadata: {},
      };
    } catch (error) {
      throw new StorageError(`failed to write object: ${describe(error)}`);
    }
  }

  async get(key: string): Promise<Uint8Array> {
    const normalized = normalizeObjectKey(key);
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: normalized,
        }),
      );
      if (!response.Body) {
        throw new ObjectNotFoundError(normalized);
      }
      return await response.Body.transformToByteArray();
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        throw error;
      }
      if (isNotFound(error)) {
        throw new ObjectNotFoundError(normalized);
      }
      throw new StorageError(`failed to read object: ${describe(error)}`);
    }
  }

  async getStream(key: string, range?: StreamRange): Promise<Readable> {
    const normalized = normalizeObjectKey(key);
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: normalized,
          ...(range && (range.start !== undefined || range.end !== undefined)
            ? { Range: `bytes=${range.start ?? 0}-${range.end !== undefined ? range.end : ''}` }
            : {}),
        }),
      );
      if (!response.Body) {
        throw new ObjectNotFoundError(normalized);
      }
      return Readable.from(response.Body as unknown as AsyncIterable<Uint8Array>, {
        objectMode: false,
      });
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        throw error;
      }
      if (isNotFound(error)) {
        throw new ObjectNotFoundError(normalized);
      }
      throw new StorageError(`failed to stream object: ${describe(error)}`);
    }
  }

  async localPath(_key: string): Promise<string | null> {
    return null;
  }

  async stat(key: string): Promise<StoredObject | null> {
    const normalized = normalizeObjectKey(key);
    try {
      const response = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: normalized }),
      );
      return {
        key: normalized,
        sizeBytes: response.ContentLength ?? 0,
        contentType: response.ContentType ?? null,
        etag: response.ETag?.replaceAll('"', '') ?? null,
        lastModified: response.LastModified?.toISOString() ?? null,
        metadata: Object.fromEntries(
          Object.entries(response.Metadata ?? {}).map(([name, value]) => [name, value ?? '']),
        ),
      };
    } catch (error) {
      if (isNotFound(error)) {
        return null;
      }
      throw new StorageError(`failed to stat object: ${describe(error)}`);
    }
  }

  async delete(key: string): Promise<void> {
    const normalized = normalizeObjectKey(key);
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: normalized }));
    } catch (error) {
      throw new StorageError(`failed to delete object: ${describe(error)}`);
    }
  }

  async createDownloadUrl(key: string, expiresInSeconds?: number): Promise<string | null> {
    const normalized = normalizeObjectKey(key);
    try {
      return await getSignedUrl(
        this.client,
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: normalized,
        }),
        { expiresIn: expiresInSeconds ?? this.presignExpiresSeconds },
      );
    } catch (error) {
      throw new StorageError(`failed to presign download: ${describe(error)}`);
    }
  }

  async createUploadUrl(
    key: string,
    options: { contentType?: string; expiresInSeconds?: number } = {},
  ): Promise<PresignedUpload | null> {
    const normalized = normalizeObjectKey(key);
    const headers: Record<string, string> = {};
    if (options.contentType) {
      headers['Content-Type'] = options.contentType;
    }
    try {
      const url = await getSignedUrl(
        this.client,
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: normalized,
          ContentType: options.contentType,
        }),
        { expiresIn: options.expiresInSeconds ?? this.presignExpiresSeconds },
      );
      return {
        url,
        method: 'PUT',
        headers,
        expiresInSeconds: options.expiresInSeconds ?? this.presignExpiresSeconds,
      };
    } catch (error) {
      throw new StorageError(`failed to presign upload: ${describe(error)}`);
    }
  }

  async close(): Promise<void> {
    this.client.destroy();
  }
}
