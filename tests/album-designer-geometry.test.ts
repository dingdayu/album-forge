import { describe, expect, it } from 'vitest';

import {
  clampFrameToPage,
  moveRect,
  rectsIntersect,
  recipeDimensions,
  recipeImageTransform,
  resizeRect,
  roundMm,
} from '@/features/albums/designer/geometry';
import { defaultEditRecipe } from '@/lib/edit/recipe';

describe('album designer geometry', () => {
  it('moves a frame without leaving the page', () => {
    expect(moveRect({ x: 0.1, y: 0.1, width: 0.4, height: 0.4 }, 0.2, 0.2)).toEqual({
      x: 0.30000000000000004,
      y: 0.30000000000000004,
      width: 0.4,
      height: 0.4,
    });
  });

  it('clamps a move at the right and bottom edges', () => {
    const moved = moveRect({ x: 0.4, y: 0.4, width: 0.4, height: 0.4 }, 1, 1);
    expect(moved.x).toBeCloseTo(0.6, 10);
    expect(moved.y).toBeCloseTo(0.6, 10);
  });

  it('clamps a move at the top-left edges', () => {
    const moved = moveRect({ x: 0.2, y: 0.2, width: 0.3, height: 0.3 }, -1, -1);
    expect(moved.x).toBe(0);
    expect(moved.y).toBe(0);
  });

  it('resizes down to the minimum size', () => {
    const resized = resizeRect({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, -1, -1, 0.05, 0.05);
    expect(resized.width).toBe(0.05);
    expect(resized.height).toBe(0.05);
  });

  it('resizes up to the page edge', () => {
    const resized = resizeRect({ x: 0.5, y: 0.5, width: 0.2, height: 0.2 }, 1, 1, 0.05, 0.05);
    expect(resized.width).toBeCloseTo(0.5, 10);
    expect(resized.height).toBeCloseTo(0.5, 10);
  });

  it('keeps a frame inside the page when clamping arbitrary geometry', () => {
    const clamped = clampFrameToPage({ x: -0.2, y: 1.2, width: 1.5, height: 0 });
    expect(clamped.x).toBe(0);
    expect(clamped.y).toBeCloseTo(0.99, 10);
    expect(clamped.width).toBe(1);
    expect(clamped.height).toBe(0.01);
  });

  it('detects frame intersection with a marquee', () => {
    expect(
      rectsIntersect(
        { x: 0.1, y: 0.1, width: 0.3, height: 0.3 },
        { x: 0.2, y: 0.2, width: 0.3, height: 0.3 },
      ),
    ).toBe(true);
    expect(
      rectsIntersect(
        { x: 0.1, y: 0.1, width: 0.1, height: 0.1 },
        { x: 0.3, y: 0.3, width: 0.1, height: 0.1 },
      ),
    ).toBe(false);
    expect(
      rectsIntersect(
        { x: 0.1, y: 0.1, width: 0.1, height: 0.1 },
        { x: 0.2, y: 0.1, width: 0.1, height: 0.1 },
      ),
    ).toBe(false);
  });

  it('rounds millimetres to one decimal place', () => {
    expect(roundMm(86.933333)).toBe(86.9);
    expect(roundMm(0.04)).toBe(0);
    expect(roundMm(304.85)).toBe(304.9);
  });
});

describe('recipe geometry for the page canvas', () => {
  it('swaps dimensions for quarter turns', () => {
    expect(recipeDimensions(300, 200, 0)).toEqual({ width: 300, height: 200 });
    expect(recipeDimensions(300, 200, 90)).toEqual({ width: 200, height: 300 });
    expect(recipeDimensions(300, 200, 180)).toEqual({ width: 300, height: 200 });
    expect(recipeDimensions(300, 200, 270)).toEqual({ width: 200, height: 300 });
  });

  it('maps rotation 90 into the transformed coordinate space', () => {
    const recipe = { ...defaultEditRecipe(), rotation: 90 as const };
    expect(recipeImageTransform(recipe, 300, 200)).toBe('translate(200 0) rotate(90)');
  });

  it('applies flips after rotation', () => {
    const recipe = { ...defaultEditRecipe(), rotation: 90 as const, flipHorizontal: true };
    expect(recipeImageTransform(recipe, 300, 200)).toBe(
      'translate(200 0) scale(-1 1) translate(200 0) rotate(90)',
    );
  });
});
