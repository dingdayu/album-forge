import 'server-only';

import sharp from 'sharp';

import type { AlbumDetail, AlbumPageDetail } from '@/lib/albums/types';
import { editRecipeV1Schema, defaultEditRecipe, type EditRecipeV1 } from '@/lib/edit/recipe';
import { renderEditedImage } from '@/lib/edit/render';
import { wrapText } from '@/lib/text/wrap';
import { AppError } from '@/lib/errors';
import type { ExportColorSpace } from './job-types';
import type { ExportPageRender } from './types';

const MM_PER_INCH = 25.4;
const MAX_PAGE_PIXELS = 120_000_000;

interface TextTypography {
  fontSizeMm: number;
  color: string;
  fontFamily: string;
  lineHeight: number;
}

const DEFAULT_TEXT_TYPOGRAPHY: TextTypography = {
  fontSizeMm: 3.2,
  color: '#5b4a3a',
  fontFamily: 'Helvetica, Arial, sans-serif',
  lineHeight: 1.2,
};

function readTextTypography(value: unknown): TextTypography {
  if (typeof value !== 'object' || value === null) return DEFAULT_TEXT_TYPOGRAPHY;
  const record = value as Record<string, unknown>;
  return {
    fontSizeMm:
      typeof record.fontSizeMm === 'number' && record.fontSizeMm > 0
        ? record.fontSizeMm
        : DEFAULT_TEXT_TYPOGRAPHY.fontSizeMm,
    color: typeof record.color === 'string' ? record.color : DEFAULT_TEXT_TYPOGRAPHY.color,
    fontFamily:
      typeof record.fontFamily === 'string'
        ? record.fontFamily
        : DEFAULT_TEXT_TYPOGRAPHY.fontFamily,
    lineHeight:
      typeof record.lineHeight === 'number' && record.lineHeight > 0
        ? record.lineHeight
        : DEFAULT_TEXT_TYPOGRAPHY.lineHeight,
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pixel(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

export interface TextOverlayOptions {
  /** Override the bleed used in the overlay (0 renders a trim-only overlay). */
  bleedMm?: number;
  widthPx?: number;
  heightPx?: number;
}

/**
 * Full-page SVG overlay for a page's text elements.
 *
 * Coordinates are normalized to the trim page, so the overlay adds the bleed
 * and converts millimetres to pixels at the render DPI. The overlay is
 * rasterized on its own (with a transparent background) and composited above
 * the photographs, which keeps the photo pipeline untouched.
 */
export function buildTextOverlaySvg(
  page: AlbumPageDetail,
  album: AlbumDetail,
  dpi: number,
  options: TextOverlayOptions = {},
): string {
  const pxPerMm = dpi / MM_PER_INCH;
  const bleedMm = options.bleedMm ?? album.bleedMm;
  const width = options.widthPx ?? Math.round((page.pageWidthMm + bleedMm * 2) * pxPerMm);
  const height = options.heightPx ?? Math.round((page.pageHeightMm + bleedMm * 2) * pxPerMm);
  const elements: string[] = [];

  for (const text of page.texts ?? []) {
    const typography = readTextTypography(text.typography);
    const boxX = (bleedMm + (text.positionX ?? 0) * page.pageWidthMm) * pxPerMm;
    const boxY = (bleedMm + (text.positionY ?? 0) * page.pageHeightMm) * pxPerMm;
    const boxWidth = (text.width ?? 1) * page.pageWidthMm * pxPerMm;
    const alignment = text.alignment ?? 'left';
    const anchor = alignment === 'left' ? 'start' : alignment === 'right' ? 'end' : 'middle';
    const x =
      alignment === 'left' ? boxX : alignment === 'right' ? boxX + boxWidth : boxX + boxWidth / 2;
    const fontSize = typography.fontSizeMm * pxPerMm;
    const lineHeight = fontSize * typography.lineHeight;
    const lines = wrapText(text.content, {
      widthMm: (text.width ?? 1) * page.pageWidthMm,
      fontSizeMm: typography.fontSizeMm,
    });
    const tspans = lines
      .map(
        (line, index) =>
          `<tspan x="${pixel(x)}" dy="${pixel(index === 0 ? 0 : lineHeight)}">${escapeXml(
            line.length > 0 ? line : ' ',
          )}</tspan>`,
      )
      .join('');

    elements.push(
      `<text x="${pixel(x)}" y="${pixel(boxY)}" font-family="${escapeXml(
        typography.fontFamily,
      )}" font-size="${pixel(fontSize)}" fill="${escapeXml(
        typography.color,
      )}" text-anchor="${anchor}" dominant-baseline="hanging" xml:space="preserve">${tspans}</text>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${elements.join(
    '',
  )}</svg>`;
}

/**
 * Crop marks in the bleed area. Marks are drawn outside the trim box so they
 * are cut away with the bleed after printing. Returns an empty string when the
 * bleed is too narrow for a useful mark.
 */
export function buildCropMarksSvg(
  width: number,
  height: number,
  bleedPx: number,
  pxPerMm: number,
): string {
  const gap = Math.max(1, Math.round(pxPerMm));
  const length = Math.min(bleedPx - gap, Math.max(2, Math.round(3 * pxPerMm)));
  if (length <= 0) return '';
  const stroke = Math.max(1, Math.round(0.2 * pxPerMm));
  const t = bleedPx;
  const lines: [number, number, number, number][] = [
    // top-left
    [t - gap - length, t - gap, t - gap, t - gap],
    [t - gap, t - gap - length, t - gap, t - gap],
    // top-right
    [width - t + gap, t - gap, width - t + gap + length, t - gap],
    [width - t + gap, t - gap - length, width - t + gap, t - gap],
    // bottom-left
    [t - gap - length, height - t + gap, t - gap, height - t + gap],
    [t - gap, height - t + gap, t - gap, height - t + gap + length],
    // bottom-right
    [width - t + gap, height - t + gap, width - t + gap + length, height - t + gap],
    [width - t + gap, height - t + gap, width - t + gap, height - t + gap + length],
  ];
  const marks = lines
    .map(
      ([x1, y1, x2, y2]) =>
        `<line x1="${pixel(x1)}" y1="${pixel(y1)}" x2="${pixel(x2)}" y2="${pixel(y2)}"/>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><g stroke="#000000" stroke-width="${stroke}" stroke-linecap="square">${marks}</g></svg>`;
}

export interface RenderPageOptions {
  /** Draw crop marks in the bleed area. Defaults to false. */
  cropMarks?: boolean;
  /** Extend edge artwork into the bleed instead of leaving it blank. Defaults to true. */
  bleedArtwork?: boolean;
  /** Output colour space. Defaults to sRGB. */
  colorSpace?: ExportColorSpace;
  /** Draw page texts into the JPEG. PDF exports turn this off and draw vector text. */
  includeText?: boolean;
}

export interface RenderPageInput extends RenderPageOptions {
  album: AlbumDetail;
  page: AlbumPageDetail;
  dpi: number;
  assetBytes: ReadonlyMap<string, Uint8Array>;
}

function recipeFor(value: unknown): EditRecipeV1 {
  if (value === null || value === undefined) {
    return defaultEditRecipe();
  }
  const parsed = editRecipeV1Schema.safeParse(value);
  return parsed.success ? parsed.data : defaultEditRecipe();
}

function backgroundColor(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'object' && value !== null && 'color' in value) {
      const color = (value as { color?: unknown }).color;
      if (typeof color === 'string' && /^#[0-9a-f]{3,8}$/i.test(color)) {
        return color;
      }
    }
  }
  return '#ffffff';
}

/**
 * Composite one album page at print DPI from original asset bytes.
 *
 * Photos are rendered from the original through the shared recipe, then
 * cover-fit into the opening. Text elements are rasterized as a transparent
 * overlay above the photographs. Edge artwork can be extended into the bleed,
 * and crop marks can be drawn outside the trim box.
 */
export async function renderAlbumPage(input: RenderPageInput): Promise<ExportPageRender> {
  const { album, page } = input;
  const dpi = Math.round(input.dpi);
  const colorSpace = input.colorSpace ?? 'srgb';
  if (!Number.isFinite(dpi) || dpi < 72 || dpi > 600) {
    throw new AppError(400, 'invalid_dpi', 'dpi must be between 72 and 600');
  }

  const pxPerMm = dpi / MM_PER_INCH;
  const bleedPx = Math.max(0, Math.round(album.bleedMm * pxPerMm));
  const trimWidth = Math.round(page.pageWidthMm * pxPerMm);
  const trimHeight = Math.round(page.pageHeightMm * pxPerMm);
  const mediaWidth = trimWidth + bleedPx * 2;
  const mediaHeight = trimHeight + bleedPx * 2;
  if (mediaWidth <= 0 || mediaHeight <= 0 || mediaWidth * mediaHeight > MAX_PAGE_PIXELS) {
    throw new AppError(422, 'page_too_large', 'the page exceeds the render pixel limit', {
      width: mediaWidth,
      height: mediaHeight,
      maxPixels: MAX_PAGE_PIXELS,
    });
  }

  const extendBleed = (input.bleedArtwork ?? true) && bleedPx > 0;
  const renderWidth = extendBleed ? trimWidth : mediaWidth;
  const renderHeight = extendBleed ? trimHeight : mediaHeight;
  const offsetPx = extendBleed ? 0 : bleedPx;
  const layers: { input: Buffer; left: number; top: number }[] = [];
  const frames = [...page.frames].toSorted(
    (left, right) => (left.zIndex ?? 0) - (right.zIndex ?? 0) || left.position - right.position,
  );

  for (const frame of frames) {
    if (!frame.assetId) continue;
    const bytes = input.assetBytes.get(frame.assetId);
    if (!bytes) continue;

    const padding = Math.max(0, frame.paddingMm ?? 0);
    const left = Math.round(offsetPx + (frame.x * page.pageWidthMm + padding) * pxPerMm);
    const top = Math.round(offsetPx + (frame.y * page.pageHeightMm + padding) * pxPerMm);
    const openingWidth = Math.max(
      1,
      Math.round((frame.width * page.pageWidthMm - padding * 2) * pxPerMm),
    );
    const openingHeight = Math.max(
      1,
      Math.round((frame.height * page.pageHeightMm - padding * 2) * pxPerMm),
    );

    let rendered;
    try {
      rendered = await renderEditedImage(bytes, recipeFor(frame.recipe), {
        maxDimension: Math.max(openingWidth, openingHeight),
        format: 'jpeg',
        quality: 95,
      });
    } catch {
      throw new AppError(422, 'photo_render_failed', 'a placed photograph could not be rendered', {
        assetId: frame.assetId,
        frameId: frame.id,
      });
    }

    const photo = await sharp(rendered.bytes)
      .resize(openingWidth, openingHeight, { fit: 'cover', position: 'centre' })
      .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
      .toBuffer();
    layers.push({ input: photo, left, top });
  }

  if (input.includeText !== false && (page.texts ?? []).length > 0) {
    const overlaySvg = extendBleed
      ? buildTextOverlaySvg(page, album, dpi, {
          bleedMm: 0,
          widthPx: trimWidth,
          heightPx: trimHeight,
        })
      : buildTextOverlaySvg(page, album, dpi);
    const overlay = await sharp(Buffer.from(overlaySvg)).png().toBuffer();
    layers.push({ input: overlay, left: 0, top: 0 });
  }

  let bytes = await sharp({
    create: {
      width: renderWidth,
      height: renderHeight,
      channels: 3,
      background: backgroundColor(page.background, album.background),
    },
  })
    .composite(layers)
    .withMetadata({ density: dpi })
    .withIccProfile(colorSpace)
    .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
    .toBuffer();

  if (extendBleed) {
    bytes = await sharp(bytes)
      .extend({
        top: bleedPx,
        bottom: bleedPx,
        left: bleedPx,
        right: bleedPx,
        extendWith: 'copy',
      })
      .withMetadata({ density: dpi })
      .withIccProfile(colorSpace)
      .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
      .toBuffer();
  }

  if (input.cropMarks && bleedPx > 0) {
    const marks = buildCropMarksSvg(mediaWidth, mediaHeight, bleedPx, pxPerMm);
    if (marks) {
      bytes = await sharp(bytes)
        .composite([{ input: Buffer.from(marks), left: 0, top: 0 }])
        .withMetadata({ density: dpi })
        .withIccProfile(colorSpace)
        .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
        .toBuffer();
    }
  }

  return { bytes, width: mediaWidth, height: mediaHeight, mimeType: 'image/jpeg', dpi };
}
