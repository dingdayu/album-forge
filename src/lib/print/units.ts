/**
 * Print geometry primitives.
 *
 * Screen pixels are never the source of truth: physical sizes are millimetres,
 * composition is normalized to 0..1, and pixels are derived at render/export
 * time from an explicit DPI. This module is framework-free and unit-tested.
 */

export const MM_PER_INCH = 25.4;

export type FitMode = 'contain' | 'cover';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function positive(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a finite positive number`);
  }
  return value;
}

export function mmToInches(mm: number): number {
  return mm / MM_PER_INCH;
}

export function inchesToMm(inches: number): number {
  return inches * MM_PER_INCH;
}

export function pxFromMm(mm: number, dpi: number): number {
  return (mm / MM_PER_INCH) * positive(dpi, 'dpi');
}

export function mmFromPx(px: number, dpi: number): number {
  return (px * MM_PER_INCH) / positive(dpi, 'dpi');
}

export function pxFromInches(inches: number, dpi: number): number {
  return inches * positive(dpi, 'dpi');
}

export function aspectRatio(width: number, height: number): number {
  return positive(width, 'width') / positive(height, 'height');
}

export function rectRight(rect: Rect): number {
  return rect.x + rect.width;
}

export function rectBottom(rect: Rect): number {
  return rect.y + rect.height;
}

export function isWithin(
  rect: Rect,
  containerWidth: number,
  containerHeight: number,
  tolerance = 1e-9,
): boolean {
  return (
    rect.x >= -tolerance &&
    rect.y >= -tolerance &&
    rectRight(rect) <= containerWidth + tolerance &&
    rectBottom(rect) <= containerHeight + tolerance
  );
}

/**
 * Scale an image into a frame, preserving aspect ratio and centering it.
 * `contain` letterboxes; `cover` overflows the frame (the caller clips).
 */
export function fitRect(
  mode: FitMode,
  imageWidth: number,
  imageHeight: number,
  frameWidth: number,
  frameHeight: number,
  frameX = 0,
  frameY = 0,
): Rect {
  positive(imageWidth, 'imageWidth');
  positive(imageHeight, 'imageHeight');
  positive(frameWidth, 'frameWidth');
  positive(frameHeight, 'frameHeight');

  const scaleX = frameWidth / imageWidth;
  const scaleY = frameHeight / imageHeight;
  const scale = mode === 'contain' ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY);

  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    x: frameX + (frameWidth - width) / 2,
    y: frameY + (frameHeight - height) / 2,
    width,
    height,
  };
}

/**
 * Single validation gate for user- or AI-supplied crop geometry. AI output must
 * pass this before it can be stored or applied.
 */
export function isValidNormalizedCrop(
  x: number,
  y: number,
  width: number,
  height: number,
  tolerance = 1e-6,
): boolean {
  const values = [x, y, width, height];
  if (!values.every(Number.isFinite)) {
    return false;
  }
  return (
    width > 0 &&
    height > 0 &&
    x >= -tolerance &&
    y >= -tolerance &&
    x + width <= 1 + tolerance &&
    y + height <= 1 + tolerance
  );
}
