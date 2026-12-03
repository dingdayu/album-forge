import { describe, expect, it } from 'vitest';

import {
  aspectRatio,
  fitRect,
  inchesToMm,
  isWithin,
  isValidNormalizedCrop,
  mmFromPx,
  mmToInches,
  pxFromInches,
  pxFromMm,
} from '@/lib/print/units';

describe('print unit conversion', () => {
  it('converts inches and millimetres', () => {
    expect(mmToInches(25.4)).toBeCloseTo(1);
    expect(inchesToMm(2)).toBeCloseTo(50.8);
    expect(pxFromMm(25.4, 300)).toBeCloseTo(300);
    expect(pxFromInches(4, 300)).toBeCloseTo(1200);
    expect(mmFromPx(1200, 300)).toBeCloseTo(101.6);
  });

  it('round-trips through pixels', () => {
    expect(mmFromPx(pxFromMm(152.4, 300), 300)).toBeCloseTo(152.4);
  });

  it.each([0, -300, Number.POSITIVE_INFINITY, Number.NaN])('rejects invalid dpi %s', (dpi) => {
    expect(() => pxFromMm(10, dpi)).toThrow();
  });

  it('computes aspect ratio', () => {
    expect(aspectRatio(3000, 2000)).toBeCloseTo(1.5);
    expect(() => aspectRatio(0, 100)).toThrow();
  });
});

describe('fitRect', () => {
  it('letterboxes a wide image into a square frame', () => {
    const rect = fitRect('contain', 2000, 1000, 500, 500);
    expect(rect).toEqual({ x: 0, y: 125, width: 500, height: 250 });
    expect(isWithin(rect, 500, 500)).toBe(true);
  });

  it('covers a square frame with a wide image and overflows', () => {
    const rect = fitRect('cover', 2000, 1000, 500, 500);
    expect(rect).toEqual({ x: -250, y: 0, width: 1000, height: 500 });
    expect(isWithin(rect, 500, 500)).toBe(false);
  });

  it('respects a frame offset', () => {
    expect(fitRect('contain', 100, 100, 100, 100, 20, 30)).toEqual({
      x: 20,
      y: 30,
      width: 100,
      height: 100,
    });
  });
});

describe('normalized crop validation', () => {
  it.each([
    [0, 0, 1, 1, true],
    [0.1, 0.2, 0.5, 0.6, true],
    [0.5, 0.5, 0.5, 0.5, true],
    [0.6, 0, 0.5, 0.5, false],
    [0, -0.1, 0.5, 0.5, false],
    [0, 0, 0, 0.5, false],
    [0, 0, Number.NaN, 0.5, false],
    [Number.POSITIVE_INFINITY, 0, 0.5, 0.5, false],
  ])('validates crop %j', (x, y, width, height, expected) => {
    expect(isValidNormalizedCrop(x, y, width, height)).toBe(expected);
  });
});
