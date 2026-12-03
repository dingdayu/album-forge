import 'server-only';

import { env } from '@/lib/config/env';
import { LocalStorageProvider } from '@/lib/storage/local';
import { PrefixedStorageProvider } from '@/lib/storage/prefixed';
import { S3StorageProvider } from '@/lib/storage/s3';
import type { StorageProvider } from '@/lib/storage/types';

let provider: StorageProvider | undefined;

/** Lazily constructed singleton; no network calls happen until first use. */
export function getStorage(): StorageProvider {
  if (!provider) {
    const base: StorageProvider =
      env.STORAGE_BACKEND === 'local'
        ? new LocalStorageProvider(env.STORAGE_LOCAL_ROOT)
        : new S3StorageProvider({
            bucket: env.S3_BUCKET,
            region: env.S3_REGION,
            endpointUrl: env.S3_ENDPOINT_URL || undefined,
            accessKeyId: env.S3_ACCESS_KEY_ID,
            secretAccessKey: env.S3_SECRET_ACCESS_KEY,
            forcePathStyle: env.S3_FORCE_PATH_STYLE,
            presignExpiresSeconds: env.S3_PRESIGN_EXPIRES_SECONDS,
          });

    provider = env.STORAGE_KEY_PREFIX
      ? new PrefixedStorageProvider(base, env.STORAGE_KEY_PREFIX)
      : base;
  }
  return provider;
}
