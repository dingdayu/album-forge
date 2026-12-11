import 'server-only';

import sharp from 'sharp';

import { getAlbum } from '@/lib/albums/service';
import { readAssetContent } from '@/lib/assets/service';
import { defaultEditRecipe, editRecipeV1Schema, type EditRecipeV1 } from '@/lib/edit/recipe';
import { renderEditedImage } from '@/lib/edit/render';
import { AppError } from '@/lib/errors';
import {
  PHOTO_EXPORT_SIZES,
  photoExportFilename,
  resolvePhotoTarget,
  sanitizeExportBaseName,
  type PhotoExportOptions,
} from './photo-types';
import { createZip, type ZipEntry } from './zip';

const MIN_DPI = 72;
const MAX_DPI = 600;
const MAX_PHOTOS = 300;

export interface AlbumPhotoExportOptions extends PhotoExportOptions {
  /** Receives 0..100 while the archive is built. */
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

export interface AlbumPhotoExportResult {
  bytes: Uint8Array;
  filename: string;
  photos: number;
  pages: number;
  size: string;
  dpi: number;
  widthMm: number;
  heightMm: number;
}

function recipeFor(value: unknown): EditRecipeV1 {
  if (value === null || value === undefined) {
    return defaultEditRecipe();
  }
  const parsed = editRecipeV1Schema.safeParse(value);
  return parsed.success ? parsed.data : defaultEditRecipe();
}

function assertNotAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new AppError(499, 'export_cancelled', 'photo export cancelled');
  }
}

/**
 * Render one placed frame at the requested photo-lab size.
 *
 * The frame recipe (crop/rotate/flip/look) is applied to the original first, so
 * the individual print matches the photograph shown in the designer. The
 * edited image is then cover-cropped into the photo paper and encoded as a
 * print-ready JPEG with the DPI recorded in its metadata.
 */
export async function renderFramePhoto(input: {
  bytes: Uint8Array;
  recipe: unknown;
  widthMm: number;
  heightMm: number;
  dpi: number;
  quality: number;
  size?: PhotoExportOptions['size'];
  orientation?: PhotoExportOptions['orientation'];
}): Promise<{ bytes: Uint8Array; widthPx: number; heightPx: number }> {
  const target = resolvePhotoTarget({
    size: input.size,
    orientation: input.orientation,
    dpi: input.dpi,
    frameWidthMm: input.widthMm,
    frameHeightMm: input.heightMm,
  });

  let edited;
  try {
    edited = await renderEditedImage(input.bytes, recipeFor(input.recipe), {
      format: 'jpeg',
      quality: 95,
      maxDimension: 100_000,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(422, 'photo_render_failed', 'the photograph could not be rendered');
  }

  const bytes = await sharp(edited.bytes, { failOn: 'error' })
    .resize(target.widthPx, target.heightPx, {
      fit: 'cover',
      position: 'centre',
      kernel: 'lanczos3',
    })
    .withMetadata({ density: input.dpi })
    .jpeg({ quality: input.quality, chromaSubsampling: '4:4:4' })
    .toBuffer();

  return { bytes, widthPx: target.widthPx, heightPx: target.heightPx };
}

/**
 * Export every placed photograph as its own JPEG and pack them into a ZIP.
 *
 * - Frames without a photograph are skipped; a frame with a broken original
 *   fails the export instead of silently dropping a print.
 * - A photograph placed in several frames is exported once per placement.
 * - Output order follows page then frame position.
 */
export async function exportAlbumPhotos(
  albumId: string,
  options: AlbumPhotoExportOptions = {},
): Promise<AlbumPhotoExportResult> {
  const dpi = Math.round(options.dpi ?? 300);
  if (!Number.isFinite(dpi) || dpi < MIN_DPI || dpi > MAX_DPI) {
    throw new AppError(
      400,
      'invalid_dpi',
      `photo export dpi must be between ${MIN_DPI} and ${MAX_DPI}`,
    );
  }
  const quality = Math.round(options.quality ?? 92);
  if (!Number.isFinite(quality) || quality < 1 || quality > 100) {
    throw new AppError(400, 'invalid_quality', 'photo export quality must be between 1 and 100');
  }
  const size = options.size ?? '4cun';
  if (!(size in PHOTO_EXPORT_SIZES)) {
    throw new AppError(400, 'invalid_photo_size', 'unknown photo export size', { size });
  }

  const album = await getAlbum(albumId);
  const selected =
    options.pageIds && options.pageIds.length > 0
      ? album.pages.filter((page) => options.pageIds?.includes(page.id))
      : album.pages;
  if (selected.length === 0) {
    throw new AppError(422, 'no_pages', 'the album has no pages to export');
  }

  const placements = selected
    .toSorted((left, right) => left.position - right.position)
    .flatMap((page) =>
      page.frames
        .toSorted((left, right) => left.position - right.position)
        .filter((frame) => Boolean(frame.assetId))
        .map((frame) => ({ page, frame })),
    );

  if (placements.length === 0) {
    throw new AppError(422, 'no_photos', 'the selected pages have no placed photographs');
  }
  if (placements.length > MAX_PHOTOS) {
    throw new AppError(422, 'too_many_photos', 'the photo export exceeds the print limit', {
      photos: placements.length,
      maxPhotos: MAX_PHOTOS,
    });
  }

  const onProgress = options.onProgress;
  onProgress?.(1);
  const assetBytes = new Map<string, Uint8Array>();
  const entries: ZipEntry[] = [];
  let nominal: { widthMm: number; heightMm: number } | null = null;

  for (const [index, { page, frame }] of placements.entries()) {
    assertNotAborted(options.signal);
    const assetId = frame.assetId;
    if (!assetId) continue;

    let original = assetBytes.get(assetId);
    if (!original) {
      original = (await readAssetContent(assetId, 'original')).bytes;
      assetBytes.set(assetId, original);
    }

    const frameWidthMm = frame.width * page.pageWidthMm;
    const frameHeightMm = frame.height * page.pageHeightMm;
    const target = resolvePhotoTarget({
      size,
      orientation: options.orientation,
      dpi,
      frameWidthMm,
      frameHeightMm,
    });
    nominal ??= { widthMm: target.widthMm, heightMm: target.heightMm };

    const rendered = await renderFramePhoto({
      bytes: original,
      recipe: frame.recipe,
      widthMm: frameWidthMm,
      heightMm: frameHeightMm,
      dpi,
      quality,
      size,
      orientation: options.orientation,
    });

    entries.push({
      name: photoExportFilename(page.position, frame.position),
      data: rendered.bytes,
    });
    onProgress?.(1 + Math.round(((index + 1) / placements.length) * 96));
  }

  assertNotAborted(options.signal);
  onProgress?.(99);
  const bytes = createZip(entries);
  onProgress?.(100);

  const base = sanitizeExportBaseName(album.name);
  return {
    bytes,
    filename: `${base}-${size}-${dpi}dpi.zip`,
    photos: entries.length,
    pages: selected.length,
    size,
    dpi,
    widthMm: nominal?.widthMm ?? 0,
    heightMm: nominal?.heightMm ?? 0,
  };
}
