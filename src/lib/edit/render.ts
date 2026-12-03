import 'server-only';

import sharp from 'sharp';

import { readAssetContent } from '@/lib/assets/service';
import { AppError } from '@/lib/errors';
import { compareRgbBuffers } from '@/lib/edit/delta-e';
import { ensureEditProxy } from '@/lib/edit/proxy';
import { normalizeRecipe, type EditRecipeV1 } from '@/lib/edit/recipe';

/**
 * Server-side renderer for an edit recipe.
 *
 * Both the proof endpoint and (in Phase 5) the export worker use this file, so
 * a proof is a faithful preview of the print path. Rendering is deterministic
 * for a pinned `sharp`/libvips build: the same bytes + recipe produce the same
 * pixels. Cross-architecture byte identity is not promised.
 *
 * Colour operators are sharp/libvips primitives (not a full colour-managed
 * pipeline): exposure is a brightness multiplier, temperature/tint are a 3x3
 * white-balance matrix, contrast pivots around mid-grey, and sharpening is
 * `sigma`/`m1`/`m2` scaled from 0..100. These are modest, deterministic
 * approximations; the browser preview must implement the same intent (ADR-16
 * target: preview vs proof ΔE00 p95 <= 2.0, max <= 4.0).
 */

export const PROOF_DEFAULT_MAX_DIMENSION = 1600;
export const PROOF_MAX_DIMENSION = 4000;

export type RenderFormat = 'jpeg' | 'webp';

export interface RenderOptions {
  maxDimension?: number;
  format?: RenderFormat;
  /** JPEG/WebP quality, 1..100 (default 90). */
  quality?: number;
}

export interface RenderedImage {
  bytes: Uint8Array;
  width: number;
  height: number;
  mimeType: string;
}

export interface ProofRender extends RenderedImage {
  source: 'original';
  renderMs: number;
}

export interface ProofReport {
  schemaVersion: 1;
  sampleSize: number;
  source: 'original';
  proxy: { width: number; height: number };
  geometry: { width: number; height: number; aspectDelta: number };
  deltaE: { mean: number; p95: number; max: number };
  renderMs: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }
  return Math.min(maximum, Math.max(minimum, value));
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function resolveMaxDimension(value: number | undefined, maximum: number): number {
  return Math.floor(clamp(value ?? PROOF_DEFAULT_MAX_DIMENSION, 1, maximum));
}

function resolveQuality(value: number | undefined): number {
  return Math.round(clamp(value ?? 90, 1, 100));
}

interface ExtractRegion {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Map a normalised crop onto integer pixels of the transformed image. */
function computeExtract(crop: EditRecipeV1['crop'], width: number, height: number): ExtractRegion {
  const left = Math.min(Math.max(Math.round(crop.x * width), 0), width - 1);
  const top = Math.min(Math.max(Math.round(crop.y * height), 0), height - 1);
  const requestedWidth = Math.max(1, Math.round(crop.width * width));
  const requestedHeight = Math.max(1, Math.round(crop.height * height));
  return {
    left,
    top,
    width: Math.min(requestedWidth, width - left),
    height: Math.min(requestedHeight, height - top),
  };
}

/**
 * Temperature/tint as per-channel gains. Positive temperature warms (R up,
 * B down); positive tint leans magenta (R/B up, G down). Diagonal-only gains
 * avoid the hue rotation a full colour matrix would introduce.
 */
function whiteBalanceMatrix(
  temperature: number,
  tint: number,
): [[number, number, number], [number, number, number], [number, number, number]] {
  const warmth = temperature / 100;
  const magenta = tint / 100;
  const red = clamp(1 + 0.15 * warmth + 0.05 * magenta, 0.25, 2);
  const green = clamp(1 - 0.1 * magenta, 0.25, 2);
  const blue = clamp(1 - 0.15 * warmth + 0.05 * magenta, 0.25, 2);
  return [
    [red, 0, 0],
    [0, green, 0],
    [0, 0, blue],
  ];
}

function sharpenOptions(sharpen: number): { sigma: number; m1: number; m2: number } {
  const amount = sharpen / 100;
  return {
    sigma: 0.5 + 1.5 * amount,
    m1: 1 + amount,
    m2: 2 + 2 * amount,
  };
}

/**
 * Render a recipe from image bytes.
 *
 * Geometry order: EXIF orientation -> recipe rotation -> flips -> normalised
 * crop -> resize. sharp always applies flip/flop *before* rotation, so the
 * flip axes are swapped for quarter turns to preserve this recipe's documented
 * order (rotate, then flip).
 */
export async function renderEditedImage(
  bytes: Uint8Array,
  recipe: EditRecipeV1,
  options: RenderOptions = {},
): Promise<RenderedImage> {
  const normalized = normalizeRecipe(recipe);
  const look = normalized.look;
  const maxDimension = resolveMaxDimension(options.maxDimension, 100_000);
  const format: RenderFormat = options.format === 'webp' ? 'webp' : 'jpeg';
  const quality = resolveQuality(options.quality);

  let metadata;
  try {
    metadata = await sharp(bytes, { failOn: 'error' }).metadata();
  } catch {
    throw new AppError(415, 'unsupported_image', 'the photograph is not a valid image');
  }

  const orientedWidth = metadata.autoOrient?.width ?? metadata.width;
  const orientedHeight = metadata.autoOrient?.height ?? metadata.height;
  if (!orientedWidth || !orientedHeight) {
    throw new AppError(415, 'unsupported_image', 'the photograph has no readable dimensions');
  }

  const rotation = normalized.rotation;
  const rotated = rotation === 90 || rotation === 270;
  const transformedWidth = rotated ? orientedHeight : orientedWidth;
  const transformedHeight = rotated ? orientedWidth : orientedHeight;

  let pipeline = sharp(bytes, { failOn: 'error' }).rotate();
  if (rotation !== 0) {
    pipeline = pipeline.rotate(rotation);
  }

  // sharp performs flips before rotation; swap the axes for quarter turns so
  // the recipe order (rotate, then flip) is preserved. A 180° turn leaves each
  // flip axis mapped to itself, so no swap is needed there.
  const swapsFlipAxes = rotation === 90 || rotation === 270;
  const preFlipVertical = swapsFlipAxes ? normalized.flipHorizontal : normalized.flipVertical;
  const preFlipHorizontal = swapsFlipAxes ? normalized.flipVertical : normalized.flipHorizontal;
  if (preFlipVertical) {
    pipeline = pipeline.flip();
  }
  if (preFlipHorizontal) {
    pipeline = pipeline.flop();
  }

  if (metadata.hasAlpha) {
    pipeline = pipeline.flatten({ background: { r: 255, g: 255, b: 255 } });
  }

  const isFullCrop =
    normalized.crop.x <= 0 &&
    normalized.crop.y <= 0 &&
    normalized.crop.width >= 1 &&
    normalized.crop.height >= 1;
  if (!isFullCrop) {
    pipeline = pipeline.extract(
      computeExtract(normalized.crop, transformedWidth, transformedHeight),
    );
  }

  pipeline = pipeline.resize({
    width: maxDimension,
    height: maxDimension,
    fit: 'inside',
    withoutEnlargement: true,
  });

  const monochrome = look.saturation <= -100;

  // White balance first (skipped for mono: the colour is discarded anyway).
  if (!monochrome && (look.temperature !== 0 || look.tint !== 0)) {
    pipeline = pipeline.recomb(whiteBalanceMatrix(look.temperature, look.tint));
  }

  // Exposure and saturation share sharp's modulate step.
  if (look.exposure !== 0 || (look.saturation !== 0 && !monochrome)) {
    const modulation: { brightness?: number; saturation?: number } = {};
    if (look.exposure !== 0) {
      modulation.brightness = 2 ** look.exposure;
    }
    if (look.saturation !== 0 && !monochrome) {
      modulation.saturation = 1 + look.saturation / 100;
    }
    pipeline = pipeline.modulate(modulation);
  }

  if (monochrome) {
    pipeline = pipeline.grayscale();
  }

  if (look.contrast !== 0) {
    // Pivot around 8-bit mid-grey (128).
    const factor = 1 + look.contrast / 100;
    pipeline = pipeline.linear(factor, 128 * (1 - factor));
  }

  if (look.sharpen > 0) {
    pipeline = pipeline.sharpen(sharpenOptions(look.sharpen));
  }

  pipeline = pipeline.toColourspace('srgb');
  pipeline = format === 'webp' ? pipeline.webp({ quality }) : pipeline.jpeg({ quality });

  try {
    const result = await pipeline.toBuffer({ resolveWithObject: true });
    return {
      bytes: result.data,
      width: result.info.width,
      height: result.info.height,
      mimeType: format === 'webp' ? 'image/webp' : 'image/jpeg',
    };
  } catch {
    throw new AppError(415, 'unsupported_image', 'the photograph could not be rendered');
  }
}

/** Render the authoritative proof from the immutable original. */
export async function renderProof(
  assetId: string,
  recipe: EditRecipeV1,
  options: { maxDimension?: number } = {},
): Promise<ProofRender> {
  const started = performance.now();
  const original = await readAssetContent(assetId, 'original');
  const maxDimension = resolveMaxDimension(options.maxDimension, PROOF_MAX_DIMENSION);
  const rendered = await renderEditedImage(original.bytes, recipe, {
    maxDimension,
    format: 'jpeg',
  });
  return {
    ...rendered,
    source: 'original',
    renderMs: Math.round(performance.now() - started),
  };
}

type Channels = 1 | 2 | 3 | 4;

interface RawRgb {
  data: Buffer;
  width: number;
  height: number;
  channels: Channels;
}

async function decodeRgb(bytes: Uint8Array): Promise<RawRgb> {
  const { data, info } = await sharp(bytes, { failOn: 'error' })
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    data,
    width: info.width,
    height: info.height,
    channels: info.channels as Channels,
  };
}

async function resizeRaw(raw: RawRgb, width: number, height: number): Promise<RawRgb> {
  if (raw.width === width && raw.height === height) {
    return raw;
  }
  const { data, info } = await sharp(raw.data, {
    raw: { width: raw.width, height: raw.height, channels: raw.channels },
  })
    .resize({ width, height, fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

/**
 * Measure how closely a recipe rendered from the edit proxy matches the same
 * recipe rendered from the original.
 *
 * Both renders target `sampleSize` (256..1024), then every pixel is compared
 * with CIEDE2000. The ADR-16 acceptance target is p95 <= 2.0 and max <= 4.0;
 * this function reports the measured numbers and never substitutes targets
 * for measurements.
 */
export async function renderProofReport(
  assetId: string,
  recipe: EditRecipeV1,
  options: { sampleSize?: number } = {},
): Promise<ProofReport> {
  const started = performance.now();
  const sampleSize = Math.round(clamp(options.sampleSize ?? 512, 256, 1024));

  const [original, proxy] = await Promise.all([
    readAssetContent(assetId, 'original'),
    ensureEditProxy(assetId),
  ]);

  const [originalRender, proxyRender] = await Promise.all([
    // A higher quality keeps JPEG ringing out of the measurement so the
    // report reflects the proxy rather than the comparison encoder.
    renderEditedImage(original.bytes, recipe, {
      maxDimension: sampleSize,
      format: 'jpeg',
      quality: 95,
    }),
    renderEditedImage(proxy.bytes, recipe, {
      maxDimension: sampleSize,
      format: 'jpeg',
      quality: 95,
    }),
  ]);

  const [originalRaw, proxyRaw] = await Promise.all([
    decodeRgb(originalRender.bytes),
    decodeRgb(proxyRender.bytes),
  ]);

  // Aspect ratios are preserved by the proxy renderer, but rounding can differ
  // by a pixel on unusual source sizes; compare on the proxy's grid.
  const alignedOriginal = await resizeRaw(originalRaw, proxyRaw.width, proxyRaw.height);
  const stats = compareRgbBuffers(alignedOriginal.data, proxyRaw.data, proxyRaw.channels, {
    width: proxyRaw.width,
    height: proxyRaw.height,
    border: 2,
  });

  const originalAspect =
    originalRender.height === 0 ? 1 : originalRender.width / originalRender.height;
  const proxyAspect = proxyRender.height === 0 ? 1 : proxyRender.width / proxyRender.height;
  const aspectDelta = proxyAspect === 0 ? 0 : Math.abs(originalAspect / proxyAspect - 1);

  return {
    schemaVersion: 1,
    sampleSize,
    source: 'original',
    proxy: { width: proxyRender.width, height: proxyRender.height },
    geometry: {
      width: originalRender.width,
      height: originalRender.height,
      aspectDelta: round(aspectDelta, 6),
    },
    deltaE: {
      mean: round(stats.mean, 4),
      p95: round(stats.p95, 4),
      max: round(stats.max, 4),
    },
    renderMs: Math.round(performance.now() - started),
  };
}
