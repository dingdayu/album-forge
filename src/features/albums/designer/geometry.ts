import type { AlbumPageDetail, FrameDetail } from '@/lib/albums/types';
import type { EditRecipeV1 } from '@/lib/edit/recipe';

export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MIN_FRAME_MM = 10;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function pageAspect(page: Pick<AlbumPageDetail, 'pageWidthMm' | 'pageHeightMm'>): number {
  return page.pageWidthMm / page.pageHeightMm;
}

export function mmToNormalized(mm: number, totalMm: number): number {
  return totalMm > 0 ? mm / totalMm : 0;
}

export function normalizedToMm(value: number, totalMm: number): number {
  return value * totalMm;
}

export function moveRect(rect: NormalizedRect, deltaX: number, deltaY: number): NormalizedRect {
  const x = clamp(rect.x + deltaX, 0, Math.max(0, 1 - rect.width));
  const y = clamp(rect.y + deltaY, 0, Math.max(0, 1 - rect.height));
  return { ...rect, x, y };
}

export function resizeRect(
  rect: NormalizedRect,
  deltaWidth: number,
  deltaHeight: number,
  minWidth: number,
  minHeight: number,
): NormalizedRect {
  const maxWidth = Math.max(minWidth, 1 - rect.x);
  const maxHeight = Math.max(minHeight, 1 - rect.y);
  const width = clamp(rect.width + deltaWidth, minWidth, maxWidth);
  const height = clamp(rect.height + deltaHeight, minHeight, maxHeight);
  return { ...rect, width, height };
}

export function clampFrameToPage(rect: NormalizedRect): NormalizedRect {
  const width = clamp(rect.width, 0.01, 1);
  const height = clamp(rect.height, 0.01, 1);
  return {
    x: clamp(rect.x, 0, Math.max(0, 1 - width)),
    y: clamp(rect.y, 0, Math.max(0, 1 - height)),
    width,
    height,
  };
}

export function frameRect(frame: FrameDetail): NormalizedRect {
  return { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
}

export function rectsIntersect(a: NormalizedRect, b: NormalizedRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function rectsEqual(a: NormalizedRect, b: NormalizedRect, tolerance = 1e-6): boolean {
  return (
    Math.abs(a.x - b.x) <= tolerance &&
    Math.abs(a.y - b.y) <= tolerance &&
    Math.abs(a.width - b.width) <= tolerance &&
    Math.abs(a.height - b.height) <= tolerance
  );
}

export function roundMm(value: number): number {
  return Math.round(value * 10) / 10;
}

export function framePhotoSizeMm(
  frame: FrameDetail,
  pageWidthMm: number,
  pageHeightMm: number,
): { width: number; height: number } {
  return {
    width: roundMm(frame.photoWidthMm ?? frame.width * pageWidthMm),
    height: roundMm(frame.photoHeightMm ?? frame.height * pageHeightMm),
  };
}

export interface RecipeDimensions {
  width: number;
  height: number;
}

export function recipeDimensions(
  width: number,
  height: number,
  rotation: EditRecipeV1['rotation'],
): RecipeDimensions {
  const swaps = rotation === 90 || rotation === 270;
  return swaps ? { width: height, height: width } : { width, height };
}

/**
 * SVG transform that maps an image drawn at `width × height` into the
 * post-rotation/flip coordinate space used by the recipe crop.
 */
export function recipeImageTransform(recipe: EditRecipeV1, width: number, height: number): string {
  const dimensions = recipeDimensions(width, height, recipe.rotation);
  const parts: string[] = [];

  if (recipe.flipHorizontal || recipe.flipVertical) {
    const scaleX = recipe.flipHorizontal ? -1 : 1;
    const scaleY = recipe.flipVertical ? -1 : 1;
    const translateX = recipe.flipHorizontal ? dimensions.width : 0;
    const translateY = recipe.flipVertical ? dimensions.height : 0;
    parts.push(`translate(${translateX} ${translateY}) scale(${scaleX} ${scaleY})`);
  }

  if (recipe.rotation === 90) {
    parts.push(`translate(${dimensions.width} 0) rotate(90)`);
  } else if (recipe.rotation === 180) {
    parts.push(`translate(${dimensions.width} ${dimensions.height}) rotate(180)`);
  } else if (recipe.rotation === 270) {
    parts.push(`translate(0 ${dimensions.height}) rotate(270)`);
  }

  return parts.join(' ');
}
