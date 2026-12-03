import { resolveLook, type EditLook } from '@/lib/edit/recipe';

/**
 * Pure browser-preview math for `EditRecipeV1`.
 *
 * This module is intentionally framework-free: no React, no DOM, no canvas.
 * It mirrors the geometry/colour intent of the server renderer
 * (`src/lib/edit/render.ts`) so the interactive preview and the proof agree on
 * the crop window and the look.
 */

export interface PreviewCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FitCropInput {
  imageWidth: number;
  imageHeight: number;
  rotation: 0 | 90 | 180 | 270;
  /** width / height of the print opening. */
  targetAspect: number;
  /** 1..4. */
  zoom: number;
  /** -100..100; 100 puts the crop flush with the right edge. */
  offsetX: number;
  /** -100..100; 100 puts the crop flush with the bottom edge. */
  offsetY: number;
}

/** Smallest crop extent we ever return; keeps the schema's `width > 0` true. */
const MIN_CROP_EXTENT = 1e-6;

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }
  return Math.min(maximum, Math.max(minimum, value));
}

function positiveDimension(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function normalizeRotation(rotation: number): 0 | 90 | 180 | 270 {
  switch (rotation) {
    case 90:
      return 90;
    case 180:
      return 180;
    case 270:
      return 270;
    default:
      return 0;
  }
}

/**
 * Pixel dimensions after the recipe's quarter-turn rotation.
 *
 * EXIF orientation is already applied by the edit proxy, so this only models
 * the recipe rotation. Invalid dimensions collapse to 1 px instead of leaking
 * `0`/`NaN` into the crop maths.
 */
export function rotationDimensions(
  imageWidth: number,
  imageHeight: number,
  rotation: 0 | 90 | 180 | 270,
): { width: number; height: number } {
  const width = positiveDimension(imageWidth);
  const height = positiveDimension(imageHeight);
  const quarterTurn = rotation === 90 || rotation === 270;
  return quarterTurn ? { width: height, height: width } : { width, height };
}

/**
 * Normalised crop that fills a print opening.
 *
 * The largest centred crop matching `targetAspect` is shrunk by `zoom`, then
 * panned by the offsets. Offsets are expressed relative to the free space, so
 * `offsetX = 100` always lands on the right edge regardless of zoom.
 */
export function fitCropToFrame(input: FitCropInput): PreviewCrop {
  const transformed = rotationDimensions(
    input.imageWidth,
    input.imageHeight,
    normalizeRotation(input.rotation),
  );
  const targetAspect =
    Number.isFinite(input.targetAspect) && input.targetAspect > 0 ? input.targetAspect : 1;
  const zoom = clamp(input.zoom, 1, 4);
  const offsetX = clamp(Number.isFinite(input.offsetX) ? input.offsetX : 0, -100, 100);
  const offsetY = clamp(Number.isFinite(input.offsetY) ? input.offsetY : 0, -100, 100);

  const imageAspect = transformed.width / transformed.height;

  // Start from the largest centred crop with the target aspect. When the
  // opening is wider than the image we use the full width; otherwise the full
  // height.
  let width = 1;
  let height = 1;
  if (targetAspect >= imageAspect) {
    height = imageAspect / targetAspect;
  } else {
    width = targetAspect / imageAspect;
  }

  width = clamp(width / zoom, MIN_CROP_EXTENT, 1);
  height = clamp(height / zoom, MIN_CROP_EXTENT, 1);

  // `width`/`height` are at most 1, so the free space is non-negative. The
  // percentage maps -100 -> 0 and +100 -> 1 of that free space.
  const x = clamp((1 - width) * (0.5 + offsetX / 200), 0, 1 - width);
  const y = clamp((1 - height) * (0.5 + offsetY / 200), 0, 1 - height);

  return { x, y, width, height };
}

/** Compare two normalised crops within an absolute tolerance. */
export function cropEquals(a: PreviewCrop, b: PreviewCrop, tolerance = 1e-6): boolean {
  const limit = Number.isFinite(tolerance) && tolerance >= 0 ? tolerance : 0;
  return (
    Math.abs(a.x - b.x) <= limit &&
    Math.abs(a.y - b.y) <= limit &&
    Math.abs(a.width - b.width) <= limit &&
    Math.abs(a.height - b.height) <= limit
  );
}

function formatFilterValue(value: number): string {
  return Number.isFinite(value) ? String(Math.round(value * 10_000) / 10_000) : '0';
}

/**
 * CSS `filter` approximation of a recipe look for the Canvas2D fallback.
 *
 * Pass the **recipe's** look (a raw `EditLook`): preset offsets are resolved
 * here, exactly as the WebGL path resolves them. Sharpening cannot be expressed
 * as a CSS filter and is deliberately omitted.
 *
 * Temperature/tint are rough: warmth adds `sepia` and hue rotation, tint leans
 * on hue rotation. CSS filters have no white-balance matrix, so a preview may
 * differ slightly from the server proof in strongly tinted images.
 */
export function cssFilterForLook(look: EditLook): string {
  const resolved = resolveLook(look);
  const exposure = 2 ** resolved.exposure;
  const contrast = clamp(1 + resolved.contrast / 100, 0, 2);
  const saturation = Math.max(0, 1 + resolved.saturation / 100);
  const warmth = resolved.temperature / 100;
  const magenta = resolved.tint / 100;
  const sepia = Math.max(0, warmth) * 0.28;
  const hue = -warmth * 20 + magenta * 15;

  const filters: string[] = [];
  if (Math.abs(exposure - 1) > 1e-4) {
    filters.push(`brightness(${formatFilterValue(exposure)})`);
  }
  if (Math.abs(contrast - 1) > 1e-4) {
    filters.push(`contrast(${formatFilterValue(contrast)})`);
  }
  if (resolved.saturation <= -100) {
    filters.push('grayscale(1)');
  } else if (Math.abs(saturation - 1) > 1e-4) {
    filters.push(`saturate(${formatFilterValue(saturation)})`);
  }
  if (sepia > 1e-4) {
    filters.push(`sepia(${formatFilterValue(sepia)})`);
  }
  if (Math.abs(hue) > 0.01) {
    filters.push(`hue-rotate(${formatFilterValue(hue)}deg)`);
  }

  return filters.length === 0 ? 'none' : filters.join(' ');
}

/** True when a look is the untouched `natural` preset. */
export function isNeutralLook(look: EditLook): boolean {
  return (
    look.preset === 'natural' &&
    look.exposure === 0 &&
    look.contrast === 0 &&
    look.saturation === 0 &&
    look.temperature === 0 &&
    look.tint === 0 &&
    look.sharpen === 0
  );
}
