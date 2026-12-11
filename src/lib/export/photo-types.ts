/**
 * Shared per-photo export contract.
 *
 * A photo export prints one placed frame at a standard photo-lab size instead of
 * printing the album page as a sheet. The module is framework-free so the UI,
 * the API schema and the server renderer can all import it.
 */

export const MM_PER_INCH = 25.4;

export const PHOTO_EXPORT_SIZES = {
  '4cun': {
    widthMm: 76.2,
    heightMm: 101.6,
    label: '4-inch · 3 × 4 in · 76.2 × 101.6 mm',
  },
  '4r': {
    widthMm: 101.6,
    heightMm: 152.4,
    label: '4R · 4 × 6 in · 101.6 × 152.4 mm',
  },
} as const;

export type PhotoExportSize = keyof typeof PHOTO_EXPORT_SIZES;
export type PhotoExportOrientation = 'auto' | 'portrait' | 'landscape';

export const PHOTO_EXPORT_SIZES_KEYS = Object.keys(PHOTO_EXPORT_SIZES) as PhotoExportSize[];

export interface PhotoExportOptions {
  size?: PhotoExportSize;
  /**
   * `auto` follows the placed frame's physical aspect; `portrait`/`landscape`
   * force the paper orientation.
   */
  orientation?: PhotoExportOrientation;
  /** Print resolution. Defaults to 300 DPI. */
  dpi?: number;
  /** Restrict the export to these pages; omitted means every page. */
  pageIds?: readonly string[];
  /** JPEG quality, 1..100. Defaults to 92. */
  quality?: number;
}

export interface PhotoExportTarget {
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
  orientation: Exclude<PhotoExportOrientation, 'auto'>;
}

function positive(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a finite positive number`);
  }
  return value;
}

export function photoPixelsFromMm(mm: number, dpi: number): number {
  return Math.max(1, Math.round((positive(mm, 'mm') / MM_PER_INCH) * positive(dpi, 'dpi')));
}

/**
 * Resolve the paper size for one frame.
 *
 * `auto` compares the frame's physical width and height on the page, not the
 * normalized frame box, so a tall A4 page and a square page behave the same.
 */
export function resolvePhotoTarget(input: {
  size?: PhotoExportSize;
  orientation?: PhotoExportOrientation;
  dpi: number;
  frameWidthMm: number;
  frameHeightMm: number;
}): PhotoExportTarget {
  const size = PHOTO_EXPORT_SIZES[input.size ?? '4cun'] ?? PHOTO_EXPORT_SIZES['4cun'];
  const shortSide = Math.min(size.widthMm, size.heightMm);
  const longSide = Math.max(size.widthMm, size.heightMm);
  const orientation =
    input.orientation === 'portrait' || input.orientation === 'landscape'
      ? input.orientation
      : input.frameWidthMm >= input.frameHeightMm
        ? 'landscape'
        : 'portrait';

  const widthMm = orientation === 'landscape' ? longSide : shortSide;
  const heightMm = orientation === 'landscape' ? shortSide : longSide;

  return {
    widthMm,
    heightMm,
    widthPx: photoPixelsFromMm(widthMm, input.dpi),
    heightPx: photoPixelsFromMm(heightMm, input.dpi),
    orientation,
  };
}

/** Stable file name inside the ZIP; ordering follows page and frame position. */
export function photoExportFilename(pagePosition: number, framePosition: number): string {
  return `p${String(pagePosition + 1).padStart(2, '0')}-f${String(framePosition + 1).padStart(
    2,
    '0',
  )}.jpg`;
}

export function sanitizeExportBaseName(name: string): string {
  return name.replaceAll(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'album';
}
