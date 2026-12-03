import 'server-only';

import { and, inArray, isNull } from 'drizzle-orm';

import { db } from '@/lib/db/client';
import { photoAssets } from '@/lib/db/schema';
import { getAlbumDetail } from '@/lib/albums/repository';
import { summarizePages, validatePage } from '@/lib/export/validation';
import type { AlbumValidationResult } from '@/lib/export/types';
import { NotFoundError } from '@/lib/errors';
import { isUuid } from '@/lib/albums/schemas';

export async function validateAlbumForExport(id: string): Promise<AlbumValidationResult> {
  if (!isUuid(id)) {
    throw new NotFoundError('album not found', { albumId: id });
  }
  const album = await getAlbumDetail(id);
  if (!album) {
    throw new NotFoundError('album not found', { albumId: id });
  }

  const assetIds = [
    ...new Set(
      album.pages.flatMap((page) =>
        page.frames
          .map((frame) => frame.assetId)
          .filter((value): value is string => Boolean(value)),
      ),
    ),
  ];
  const dimensions = new Map<string, { width: number | null; height: number | null }>();
  if (assetIds.length > 0) {
    const rows = await db
      .select({ id: photoAssets.id, width: photoAssets.widthPx, height: photoAssets.heightPx })
      .from(photoAssets)
      .where(and(inArray(photoAssets.id, assetIds), isNull(photoAssets.deletedAt)));
    for (const row of rows) {
      dimensions.set(row.id, { width: row.width, height: row.height });
    }
  }

  const pages = album.pages.map((page) =>
    validatePage({
      pageId: page.id,
      position: page.position,
      pageWidthMm: page.pageWidthMm,
      pageHeightMm: page.pageHeightMm,
      safeMarginMm: album.safeMarginMm,
      textCount: page.texts.length,
      frames: page.frames.map((frame) => {
        const asset = frame.assetId ? dimensions.get(frame.assetId) : undefined;
        return {
          id: frame.id,
          position: frame.position,
          assetId: frame.assetId ?? null,
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
          photoWidthMm: frame.photoWidthMm ?? null,
          photoHeightMm: frame.photoHeightMm ?? null,
          assetWidthPx: asset?.width ?? null,
          assetHeightPx: asset?.height ?? null,
        };
      }),
    }),
  );

  return {
    albumId: album.id,
    name: album.name,
    revision: album.revision,
    dpi: album.dpi,
    pages,
    summary: summarizePages(pages),
    checkedAt: new Date().toISOString(),
  };
}
