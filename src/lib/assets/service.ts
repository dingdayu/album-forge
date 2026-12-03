import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

import { env } from '@/lib/config/env';
import { AppError, BadRequestError, NotFoundError, errorMessage } from '@/lib/errors';
import { getFilesystemBrowser } from '@/lib/fs';
import { getStorage } from '@/lib/storage';
import { ObjectNotFoundError, StorageError } from '@/lib/storage/types';
import { inspectImage, renderDerivatives } from '@/lib/assets/image';
import {
  createAssetRecord,
  findAssetByChecksum,
  findAssetById,
  getAssetStorageKeys,
  listAssets,
} from '@/lib/assets/repository';
import type {
  AssetDetail,
  AssetListQuery,
  AssetListResponse,
  AssetSourceType,
  ImportAssetResponse,
} from '@/lib/assets/types';

const MAX_FILENAME_LENGTH = 512;

function maxUploadBytes(): number {
  return env.MAX_UPLOAD_MB * 1024 * 1024;
}

export function sanitizeFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? 'photo';
  const cleaned = [...base]
    .map((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127 || '<>:"|?*'.includes(character) ? '_' : character;
    })
    .join('')
    .trim()
    .slice(0, MAX_FILENAME_LENGTH);
  return cleaned || 'photo';
}

function checksum(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export interface ImportPhotoInput {
  filename: string;
  bytes: Uint8Array;
  sourceType: AssetSourceType;
  sourceRef?: Record<string, unknown> | null;
  allowDuplicate?: boolean;
}

/**
 * Import an original image into the library.
 *
 * The original is written first, then derivatives, then the database row. Any
 * failure removes the objects written for this asset; the original file is
 * never modified. Duplicate SHA-256 values return the existing asset unless
 * `allowDuplicate` is requested.
 */
export async function importPhoto(input: ImportPhotoInput): Promise<ImportAssetResponse> {
  if (input.bytes.byteLength === 0) {
    throw new BadRequestError('the uploaded file is empty');
  }
  if (input.bytes.byteLength > maxUploadBytes()) {
    throw new AppError(413, 'file_too_large', 'the file exceeds the configured upload limit', {
      sizeBytes: input.bytes.byteLength,
      maxBytes: maxUploadBytes(),
    });
  }

  const digest = checksum(input.bytes);
  if (!input.allowDuplicate) {
    const existing = await findAssetByChecksum(digest);
    if (existing) {
      return { asset: existing, duplicate: true };
    }
  }

  const info = await inspectImage(input.bytes);
  const derivatives = await renderDerivatives(input.bytes);

  const assetId = randomUUID();
  const originalKey = `assets/${assetId}/original.${info.extension}`;
  const thumbnailKey = `derivatives/${assetId}/thumbnail.webp`;
  const previewKey = `derivatives/${assetId}/preview.webp`;
  const storage = getStorage();
  const written: string[] = [];

  try {
    await storage.put(originalKey, input.bytes, info.mimeType);
    written.push(originalKey);
    await storage.put(thumbnailKey, derivatives.thumbnail, 'image/webp');
    written.push(thumbnailKey);
    await storage.put(previewKey, derivatives.preview, 'image/webp');
    written.push(previewKey);

    await createAssetRecord({
      asset: {
        id: assetId,
        storageBackend: storage.kind,
        storageKey: originalKey,
        originalFilename: sanitizeFilename(input.filename),
        mimeType: info.mimeType,
        fileSizeBytes: input.bytes.byteLength,
        widthPx: info.widthPx,
        heightPx: info.heightPx,
        checksumSha256: digest,
        sourceType: input.sourceType,
        sourceRef: input.sourceRef ?? null,
        importedAt: new Date(),
        thumbnailKey,
        previewKey,
      },
      metadata: {
        capturedAt: info.capturedAt,
        cameraMake: info.cameraMake,
        cameraModel: info.cameraModel,
        lens: info.lens,
        orientation: info.orientation,
        gpsLatitude: info.gpsLatitude?.toString() ?? null,
        gpsLongitude: info.gpsLongitude?.toString() ?? null,
        rawExif: info.rawExif,
        extractedAt: new Date(),
      },
    });
  } catch (error) {
    await Promise.all(written.map((key) => storage.delete(key).catch(() => undefined)));
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(500, 'asset_import_failed', 'the photograph could not be imported', {
      reason: errorMessage(error),
    });
  }

  const asset = await findAssetById(assetId);
  if (!asset) {
    throw new AppError(500, 'asset_import_failed', 'the imported asset could not be read back');
  }
  return { asset, duplicate: false };
}

export async function importPhotoFromRoot(
  rootId: string,
  relativePath: string,
  allowDuplicate = false,
): Promise<ImportAssetResponse> {
  const file = await getFilesystemBrowser().readFile(rootId, relativePath, maxUploadBytes());
  return importPhoto({
    filename: path.posix.basename(file.path),
    bytes: file.bytes,
    sourceType: 'filesystem',
    sourceRef: { root: rootId, path: file.path },
    allowDuplicate,
  });
}

export async function listPhotoAssets(query: AssetListQuery): Promise<AssetListResponse> {
  return listAssets(query);
}

export async function getPhotoAsset(id: string): Promise<AssetDetail> {
  const asset = await findAssetById(id);
  if (!asset) {
    throw new NotFoundError('photograph not found', { assetId: id });
  }
  return asset;
}

export type AssetContentVariant = 'original' | 'thumbnail' | 'preview';

export interface AssetContent {
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
}

export async function readAssetContent(
  id: string,
  variant: AssetContentVariant,
): Promise<AssetContent> {
  const asset = await getAssetStorageKeys(id);
  if (!asset) {
    throw new NotFoundError('photograph not found', { assetId: id });
  }

  const key =
    variant === 'original'
      ? asset.storageKey
      : variant === 'thumbnail'
        ? asset.thumbnailKey
        : asset.previewKey;
  if (!key) {
    throw new NotFoundError('derivative not available', { assetId: id, variant });
  }

  try {
    const bytes = await getStorage().get(key);
    return {
      bytes,
      mimeType: variant === 'original' ? asset.mimeType : 'image/webp',
      filename: asset.filename,
    };
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      throw new NotFoundError('photograph content not found', { assetId: id, variant });
    }
    if (error instanceof StorageError) {
      throw new AppError(502, 'storage_error', 'the storage provider could not read the object');
    }
    throw error;
  }
}
