import { describe, expect, it } from 'vitest';

import {
  cropEquals,
  cssFilterForLook,
  fitCropToFrame,
  isNeutralLook,
  rotationDimensions,
  type PreviewCrop,
} from '@/lib/edit/preview';
import { resolveLook, type EditLook } from '@/lib/edit/recipe';

const IMAGE_WIDTH = 600;
const IMAGE_HEIGHT = 400;

function look(overrides: Partial<EditLook> = {}): EditLook {
  return {
    preset: 'natural',
    exposure: 0,
    contrast: 0,
    saturation: 0,
    temperature: 0,
    tint: 0,
    sharpen: 0,
    ...overrides,
  };
}

function squareCrop(
  overrides: {
    rotation?: 0 | 90 | 180 | 270;
    targetAspect?: number;
    zoom?: number;
    offsetX?: number;
    offsetY?: number;
    imageWidth?: number;
    imageHeight?: number;
  } = {},
): PreviewCrop {
  return fitCropToFrame({
    imageWidth: overrides.imageWidth ?? IMAGE_WIDTH,
    imageHeight: overrides.imageHeight ?? IMAGE_HEIGHT,
    rotation: overrides.rotation ?? 0,
    targetAspect: overrides.targetAspect ?? 1,
    zoom: overrides.zoom ?? 1,
    offsetX: overrides.offsetX ?? 0,
    offsetY: overrides.offsetY ?? 0,
  });
}

describe('rotationDimensions', () => {
  it('keeps dimensions for 0 and 180 degrees', () => {
    expect(rotationDimensions(IMAGE_WIDTH, IMAGE_HEIGHT, 0)).toEqual({
      width: IMAGE_WIDTH,
      height: IMAGE_HEIGHT,
    });
    expect(rotationDimensions(IMAGE_WIDTH, IMAGE_HEIGHT, 180)).toEqual({
      width: IMAGE_WIDTH,
      height: IMAGE_HEIGHT,
    });
  });

  it('swaps dimensions for quarter turns', () => {
    expect(rotationDimensions(IMAGE_WIDTH, IMAGE_HEIGHT, 90)).toEqual({
      width: IMAGE_HEIGHT,
      height: IMAGE_WIDTH,
    });
    expect(rotationDimensions(IMAGE_WIDTH, IMAGE_HEIGHT, 270)).toEqual({
      width: IMAGE_HEIGHT,
      height: IMAGE_WIDTH,
    });
  });

  it('never returns zero for invalid dimensions', () => {
    expect(rotationDimensions(0, 0, 0)).toEqual({ width: 1, height: 1 });
    expect(rotationDimensions(-5, 100, 0)).toEqual({ width: 1, height: 100 });
  });
});

describe('fitCropToFrame', () => {
  it('centres the largest square crop in a 3:2 image at zoom 1', () => {
    const crop = squareCrop();
    expect(crop.width).toBeCloseTo(2 / 3, 10);
    expect(crop.height).toBeCloseTo(1, 10);
    expect(crop.x).toBeCloseTo(1 / 6, 10);
    expect(crop.y).toBeCloseTo(0, 10);
  });

  it('honours the target aspect in both orientations', () => {
    const wide = squareCrop({ targetAspect: 2 });
    expect(wide.width).toBeCloseTo(1, 10);
    expect(wide.height).toBeCloseTo(0.75, 10);

    const tall = squareCrop({ targetAspect: 4 / 5 });
    expect(tall.height).toBeCloseTo(1, 10);
    expect(tall.width).toBeCloseTo(0.8 / 1.5, 10);
  });

  it('keeps the target aspect after a quarter turn', () => {
    const crop = squareCrop({ rotation: 90 });
    const transformed = rotationDimensions(IMAGE_WIDTH, IMAGE_HEIGHT, 90);
    const aspect = (crop.width * transformed.width) / (crop.height * transformed.height);
    expect(aspect).toBeCloseTo(1, 10);
    expect(crop.width).toBeCloseTo(1, 10);
    expect(crop.height).toBeCloseTo(2 / 3, 10);
  });

  it('halves both crop dimensions when zoom doubles', () => {
    const zoomOne = squareCrop();
    const zoomTwo = squareCrop({ zoom: 2 });
    expect(zoomTwo.width).toBeCloseTo(zoomOne.width / 2, 10);
    expect(zoomTwo.height).toBeCloseTo(zoomOne.height / 2, 10);
    expect(zoomTwo.x).toBeCloseTo(1 / 3, 10);
    expect(zoomTwo.y).toBeCloseTo(0.25, 10);
  });

  it('pushes the crop to the right and bottom edges at offset 100', () => {
    const crop = squareCrop({ zoom: 2, offsetX: 100, offsetY: 100 });
    expect(crop.x + crop.width).toBeCloseTo(1, 10);
    expect(crop.y + crop.height).toBeCloseTo(1, 10);

    const topLeft = squareCrop({ zoom: 2, offsetX: -100, offsetY: -100 });
    expect(topLeft.x).toBeCloseTo(0, 10);
    expect(topLeft.y).toBeCloseTo(0, 10);
  });

  it('clamps zoom and offsets', () => {
    expect(squareCrop({ zoom: 0 })).toEqual(squareCrop({ zoom: 1 }));
    expect(squareCrop({ zoom: 9 })).toEqual(squareCrop({ zoom: 4 }));
    expect(squareCrop({ zoom: 2, offsetX: 1000 })).toEqual(squareCrop({ zoom: 2, offsetX: 100 }));
    expect(squareCrop({ zoom: 2, offsetY: -1000 })).toEqual(squareCrop({ zoom: 2, offsetY: -100 }));
  });

  it('handles invalid image dimensions, aspect, zoom and offsets', () => {
    const crop = fitCropToFrame({
      imageWidth: 0,
      imageHeight: Number.NaN,
      rotation: 0,
      targetAspect: 0,
      zoom: Number.POSITIVE_INFINITY,
      offsetX: Number.NaN,
      offsetY: Number.NaN,
    });

    expect(crop).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(Number.isFinite(crop.x)).toBe(true);
    expect(Number.isFinite(crop.y)).toBe(true);
  });

  it('never produces a zero or out-of-bounds crop for extreme aspects', () => {
    for (const targetAspect of [1e-6, 1e6]) {
      for (const rotation of [0, 90, 180, 270] as const) {
        const crop = squareCrop({ targetAspect, rotation, zoom: 4 });
        expect(crop.width).toBeGreaterThan(0);
        expect(crop.height).toBeGreaterThan(0);
        expect(crop.x).toBeGreaterThanOrEqual(0);
        expect(crop.y).toBeGreaterThanOrEqual(0);
        expect(crop.x + crop.width).toBeLessThanOrEqual(1 + 1e-12);
        expect(crop.y + crop.height).toBeLessThanOrEqual(1 + 1e-12);
        expect(Number.isFinite(crop.x)).toBe(true);
        expect(Number.isFinite(crop.y)).toBe(true);
      }
    }
  });
});

describe('cropEquals', () => {
  it('compares within the default tolerance', () => {
    const base: PreviewCrop = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
    expect(cropEquals(base, { ...base })).toBe(true);
    expect(cropEquals(base, { ...base, x: base.x + 5e-7 })).toBe(true);
    expect(cropEquals(base, { ...base, x: base.x + 1e-4 })).toBe(false);
  });

  it('honours an explicit tolerance', () => {
    const base: PreviewCrop = { x: 0, y: 0, width: 1, height: 1 };
    expect(cropEquals(base, { ...base, width: 0.999 }, 0.01)).toBe(true);
    expect(cropEquals(base, { ...base, width: 0.999 }, 0.0001)).toBe(false);
  });

  it('requires exact equality at tolerance zero', () => {
    const base: PreviewCrop = { x: 0, y: 0, width: 1, height: 1 };
    expect(cropEquals(base, base, 0)).toBe(true);
    expect(cropEquals(base, { ...base, height: 1 + 1e-12 }, 0)).toBe(false);
  });
});

describe('cssFilterForLook', () => {
  it('returns a neutral marker for an untouched natural look', () => {
    expect(cssFilterForLook(look())).toBe('none');
  });

  it('uses grayscale for the mono preset', () => {
    const filter = cssFilterForLook(look({ preset: 'mono' }));
    expect(filter).toContain('grayscale(1)');
    expect(filter).not.toContain('saturate');
    expect(filter).not.toContain('brightness');
  });

  it('reflects exposure, contrast and saturation', () => {
    const filter = cssFilterForLook(look({ exposure: 1, contrast: 50, saturation: 50 }));
    expect(filter).toContain('brightness(2)');
    expect(filter).toContain('contrast(1.5)');
    expect(filter).toContain('saturate(1.5)');
    expect(filter).not.toContain('grayscale');
  });

  it('approximates warm and cool temperatures', () => {
    const warm = cssFilterForLook(look({ temperature: 100 }));
    expect(warm).toContain('sepia(0.28)');
    expect(warm).toContain('hue-rotate(-20deg)');

    const cool = cssFilterForLook(look({ temperature: -100 }));
    expect(cool).toContain('hue-rotate(20deg)');
    expect(cool).not.toContain('sepia');
  });

  it('applies preset offsets once', () => {
    const resolved = resolveLook(look({ preset: 'warm' }));
    expect(resolved.temperature).toBe(12);

    // 12/100 warmth resolves to sepia(0.0336) and hue-rotate(-2.4deg).
    const filter = cssFilterForLook(look({ preset: 'warm' }));
    expect(filter).toContain('sepia(0.0336)');
    expect(filter).toContain('hue-rotate(-2.4deg)');
  });

  it('never emits sharpen, which CSS filters cannot express', () => {
    const filter = cssFilterForLook(look({ sharpen: 100 }));
    expect(filter).toBe('none');
    expect(filter).not.toContain('sharpen');
  });
});

describe('isNeutralLook', () => {
  it('is true only for the untouched natural preset', () => {
    expect(isNeutralLook(look())).toBe(true);
  });

  it('is false when any numeric field is adjusted', () => {
    expect(isNeutralLook(look({ exposure: 0.1 }))).toBe(false);
    expect(isNeutralLook(look({ contrast: -1 }))).toBe(false);
    expect(isNeutralLook(look({ saturation: 1 }))).toBe(false);
    expect(isNeutralLook(look({ temperature: 1 }))).toBe(false);
    expect(isNeutralLook(look({ tint: 1 }))).toBe(false);
    expect(isNeutralLook(look({ sharpen: 1 }))).toBe(false);
  });

  it('is false for a non-natural preset even with zero offsets', () => {
    expect(isNeutralLook(look({ preset: 'warm' }))).toBe(false);
    expect(isNeutralLook(look({ preset: 'mono' }))).toBe(false);
  });
});
