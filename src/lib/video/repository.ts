import 'server-only';

import { and, count, desc, eq, isNull } from 'drizzle-orm';

import { db } from '@/lib/db/client';
import { videoAssets } from '@/lib/db/schema';
import { videoPosterUrl, videoStreamUrl, type VideoDetail, type VideoSummary } from './types';

type VideoRow = typeof videoAssets.$inferSelect;

function toSummary(row: VideoRow): VideoSummary {
  return {
    id: row.id,
    filename: row.originalFilename,
    mimeType: row.mimeType,
    sizeBytes: row.fileSizeBytes,
    durationMs: row.durationMs,
    widthPx: row.widthPx,
    heightPx: row.heightPx,
    fps: row.fps,
    codec: row.codec,
    rotation: row.rotation,
    hasAudio: row.hasAudio,
    sourceType: row.sourceType,
    analysisStatus: row.analysisStatus,
    analysisProgress: row.analysisProgress,
    analysisStage: row.analysisStage,
    analysisError: row.analysisError,
    posterUrl: videoPosterUrl(row.id),
    streamUrl: videoStreamUrl(row.id),
    importedAt: row.importedAt.toISOString(),
  };
}

function toDetail(row: VideoRow): VideoDetail {
  return {
    ...toSummary(row),
    analysisResult: null,
    analyzedAt: row.analyzedAt?.toISOString() ?? null,
    ...(row.analysisResult
      ? { analysisResult: row.analysisResult as unknown as VideoDetail['analysisResult'] }
      : {}),
  };
}

export async function findVideoByChecksum(checksum: string): Promise<VideoSummary | null> {
  const [row] = await db
    .select()
    .from(videoAssets)
    .where(and(eq(videoAssets.checksumSha256, checksum), isNull(videoAssets.deletedAt)))
    .limit(1);
  return row ? toSummary(row) : null;
}

export async function createVideoRecord(values: typeof videoAssets.$inferInsert): Promise<void> {
  await db.insert(videoAssets).values(values);
}

export async function listVideoRows(limit: number, offset: number): Promise<VideoSummary[]> {
  const rows = await db
    .select()
    .from(videoAssets)
    .where(isNull(videoAssets.deletedAt))
    .orderBy(desc(videoAssets.importedAt))
    .limit(limit)
    .offset(offset);
  return rows.map(toSummary);
}

export async function countVideos(): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(videoAssets)
    .where(isNull(videoAssets.deletedAt));
  return Number(row?.value ?? 0);
}

export async function getVideoRow(id: string): Promise<VideoDetail | null> {
  const [row] = await db
    .select()
    .from(videoAssets)
    .where(and(eq(videoAssets.id, id), isNull(videoAssets.deletedAt)))
    .limit(1);
  return row ? toDetail(row) : null;
}

export async function getVideoStorageRow(id: string): Promise<{
  storageKey: string;
  posterKey: string | null;
  mimeType: string;
  filename: string;
  fileSizeBytes: number;
} | null> {
  const [row] = await db
    .select({
      storageKey: videoAssets.storageKey,
      posterKey: videoAssets.posterKey,
      mimeType: videoAssets.mimeType,
      filename: videoAssets.originalFilename,
      fileSizeBytes: videoAssets.fileSizeBytes,
    })
    .from(videoAssets)
    .where(and(eq(videoAssets.id, id), isNull(videoAssets.deletedAt)))
    .limit(1);
  return row ?? null;
}

export async function updateVideoAnalysis(
  id: string,
  values: Partial<typeof videoAssets.$inferInsert>,
): Promise<void> {
  await db.update(videoAssets).set(values).where(eq(videoAssets.id, id));
}

export { toSummary, toDetail };
