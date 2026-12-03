import 'server-only';

import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  isNotNull,
  isNull,
  lte,
  type SQL,
} from 'drizzle-orm';

import { db } from '@/lib/db/client';
import { photoAssets, photoMetadata } from '@/lib/db/schema';
import type {
  AssetDetail,
  AssetListQuery,
  AssetListResponse,
  AssetSourceType,
  AssetSummary,
} from '@/lib/assets/types';
import { assetContentUrl, assetThumbnailUrl } from '@/lib/assets/types';

const summarySelection = {
  id: photoAssets.id,
  filename: photoAssets.originalFilename,
  mimeType: photoAssets.mimeType,
  sizeBytes: photoAssets.fileSizeBytes,
  widthPx: photoAssets.widthPx,
  heightPx: photoAssets.heightPx,
  importedAt: photoAssets.importedAt,
  sourceType: photoAssets.sourceType,
  checksumSha256: photoAssets.checksumSha256,
  capturedAt: photoMetadata.capturedAt,
  cameraMake: photoMetadata.cameraMake,
  cameraModel: photoMetadata.cameraModel,
  gpsLatitude: photoMetadata.gpsLatitude,
  gpsLongitude: photoMetadata.gpsLongitude,
} as const;

const detailSelection = {
  ...summarySelection,
  lens: photoMetadata.lens,
  orientation: photoMetadata.orientation,
} as const;

type SummaryRow = {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  importedAt: Date;
  sourceType: AssetSourceType;
  checksumSha256: string;
  capturedAt: Date | null;
  cameraMake: string | null;
  cameraModel: string | null;
  gpsLatitude: string | null;
  gpsLongitude: string | null;
};

type DetailRow = SummaryRow & {
  lens: string | null;
  orientation: number | null;
};

function gps(row: SummaryRow): { latitude: number; longitude: number } | null {
  if (row.gpsLatitude === null || row.gpsLongitude === null) {
    return null;
  }
  const latitude = Number(row.gpsLatitude);
  const longitude = Number(row.gpsLongitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

export function toAssetSummary(row: SummaryRow): AssetSummary {
  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    widthPx: row.widthPx,
    heightPx: row.heightPx,
    capturedAt: row.capturedAt?.toISOString() ?? null,
    importedAt: row.importedAt.toISOString(),
    cameraMake: row.cameraMake,
    cameraModel: row.cameraModel,
    hasGps: gps(row) !== null,
    sourceType: row.sourceType,
    checksumSha256: row.checksumSha256,
    thumbnailUrl: assetThumbnailUrl(row.id),
    contentUrl: assetContentUrl(row.id),
  };
}

function toAssetDetail(row: DetailRow): AssetDetail {
  const coordinates = gps(row);
  return {
    ...toAssetSummary(row),
    metadata: {
      capturedAt: row.capturedAt?.toISOString() ?? null,
      cameraMake: row.cameraMake,
      cameraModel: row.cameraModel,
      lens: row.lens,
      orientation: row.orientation,
      gps: coordinates,
    },
  };
}

export async function findAssetByChecksum(checksum: string): Promise<AssetSummary | null> {
  const rows = await db
    .select(summarySelection)
    .from(photoAssets)
    .leftJoin(photoMetadata, eq(photoMetadata.assetId, photoAssets.id))
    .where(and(eq(photoAssets.checksumSha256, checksum), isNull(photoAssets.deletedAt)))
    .limit(1);
  const row = rows[0];
  return row ? toAssetSummary(row) : null;
}

export async function findAssetById(id: string): Promise<AssetDetail | null> {
  const rows = await db
    .select(detailSelection)
    .from(photoAssets)
    .leftJoin(photoMetadata, eq(photoMetadata.assetId, photoAssets.id))
    .where(and(eq(photoAssets.id, id), isNull(photoAssets.deletedAt)))
    .limit(1);
  const row = rows[0];
  return row ? toAssetDetail(row) : null;
}

export async function getAssetStorageKeys(id: string): Promise<{
  id: string;
  filename: string;
  mimeType: string;
  storageKey: string;
  thumbnailKey: string | null;
  previewKey: string | null;
} | null> {
  const rows = await db
    .select({
      id: photoAssets.id,
      filename: photoAssets.originalFilename,
      mimeType: photoAssets.mimeType,
      storageKey: photoAssets.storageKey,
      thumbnailKey: photoAssets.thumbnailKey,
      previewKey: photoAssets.previewKey,
    })
    .from(photoAssets)
    .where(and(eq(photoAssets.id, id), isNull(photoAssets.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

export async function listAssets(query: AssetListQuery): Promise<AssetListResponse> {
  const limit = Math.min(Math.max(query.limit ?? 40, 1), 100);
  const offset = Math.max(query.offset ?? 0, 0);
  const conditions: Array<SQL | undefined> = [isNull(photoAssets.deletedAt)];

  if (query.q?.trim()) {
    conditions.push(ilike(photoAssets.originalFilename, `%${escapeLike(query.q.trim())}%`));
  }
  if (query.from) {
    conditions.push(gte(photoMetadata.capturedAt, new Date(query.from)));
  }
  if (query.to) {
    conditions.push(lte(photoMetadata.capturedAt, new Date(query.to)));
  }
  if (query.hasGps) {
    conditions.push(isNotNull(photoMetadata.gpsLatitude), isNotNull(photoMetadata.gpsLongitude));
  }
  if (query.camera?.trim()) {
    conditions.push(ilike(photoMetadata.cameraModel, `%${escapeLike(query.camera.trim())}%`));
  }
  if (query.source) {
    conditions.push(eq(photoAssets.sourceType, query.source));
  }

  const where = and(...conditions);
  const sortColumn =
    query.sort === 'filename'
      ? photoAssets.originalFilename
      : query.sort === 'capturedAt'
        ? photoMetadata.capturedAt
        : query.sort === 'fileSize'
          ? photoAssets.fileSizeBytes
          : photoAssets.importedAt;
  const direction = query.order === 'asc' ? asc : desc;

  const [rows, totalRows] = await Promise.all([
    db
      .select(summarySelection)
      .from(photoAssets)
      .leftJoin(photoMetadata, eq(photoMetadata.assetId, photoAssets.id))
      .where(where)
      .orderBy(direction(sortColumn))
      .limit(limit)
      .offset(offset),
    db
      .select({ value: count() })
      .from(photoAssets)
      .leftJoin(photoMetadata, eq(photoMetadata.assetId, photoAssets.id))
      .where(where),
  ]);

  const total = Number(totalRows[0]?.value ?? 0);
  return {
    items: rows.map(toAssetSummary),
    total,
    offset,
    limit,
    hasMore: offset + rows.length < total,
  };
}

export interface NewAssetRecord {
  asset: typeof photoAssets.$inferInsert & { id: string };
  metadata: Omit<typeof photoMetadata.$inferInsert, 'assetId'>;
}

export async function createAssetRecord(record: NewAssetRecord): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(photoAssets).values(record.asset);
    await tx.insert(photoMetadata).values({
      ...record.metadata,
      assetId: record.asset.id,
    });
  });
}
