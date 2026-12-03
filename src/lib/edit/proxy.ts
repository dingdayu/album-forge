import 'server-only';

import sharp from 'sharp';

import { readAssetContent } from '@/lib/assets/service';
import { AppError } from '@/lib/errors';
import { getStorage } from '@/lib/storage';
import { ObjectNotFoundError, StorageError } from '@/lib/storage/types';

/** Longest edge of the browser edit proxy, in pixels. */
export const EDIT_PROXY_MAX_DIMENSION = 2560;

export const EDIT_PROXY_FORMAT = 'image/webp';

export interface EditProxy {
  bytes: Uint8Array;
  mimeType: typeof EDIT_PROXY_FORMAT;
  width: number;
  height: number;
  /** True when the object was already present and did not need rendering. */
  cached: boolean;
}

/** Deterministic storage key; never returned to clients. */
export function editProxyStorageKey(assetId: string): string {
  return `derivatives/${assetId}/proxy-${EDIT_PROXY_MAX_DIMENSION}.webp`;
}

async function dimensions(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  const metadata = await sharp(bytes, { failOn: 'error' }).metadata();
  if (!metadata.width || !metadata.height) {
    throw new AppError(500, 'proxy_render_failed', 'the edit proxy has no readable dimensions');
  }
  return { width: metadata.width, height: metadata.height };
}

/**
 * Lazily build (and cache) a 2560 px sRGB WebP edit proxy from the original.
 *
 * Caching is write-through-on-miss: the object key is fixed, so concurrent
 * first requests render the same image and the local storage provider's
 * temp-file + rename keeps each write atomic; last write wins and every
 * response is a complete, valid image.
 */
export async function ensureEditProxy(assetId: string): Promise<EditProxy> {
  const key = editProxyStorageKey(assetId);
  const storage = getStorage();

  try {
    const cachedBytes = await storage.get(key);
    const size = await dimensions(cachedBytes);
    return {
      bytes: cachedBytes,
      mimeType: EDIT_PROXY_FORMAT,
      width: size.width,
      height: size.height,
      cached: true,
    };
  } catch (error) {
    if (!(error instanceof ObjectNotFoundError)) {
      if (error instanceof StorageError) {
        throw new AppError(502, 'storage_error', 'the edit proxy could not be read');
      }
      throw error;
    }
    // Cache miss: fall through and render from the original.
  }

  const original = await readAssetContent(assetId, 'original');

  let bytes: Buffer;
  try {
    bytes = await sharp(original.bytes, { failOn: 'error' })
      .rotate() // apply EXIF orientation before anything else
      .resize({
        width: EDIT_PROXY_MAX_DIMENSION,
        height: EDIT_PROXY_MAX_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .toColourspace('srgb')
      .webp({ quality: 90, smartSubsample: true })
      .toBuffer();
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      415,
      'unsupported_image',
      'the photograph could not be prepared for editing',
    );
  }

  try {
    await storage.put(key, bytes, EDIT_PROXY_FORMAT);
  } catch {
    throw new AppError(502, 'storage_error', 'the edit proxy could not be stored');
  }

  const size = await dimensions(bytes);
  return {
    bytes,
    mimeType: EDIT_PROXY_FORMAT,
    width: size.width,
    height: size.height,
    cached: false,
  };
}
