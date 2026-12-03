import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import {
  DEFAULT_CROP,
  LOOK_PRESET_OFFSETS,
  defaultEditRecipe,
  editRecipeV1Schema,
  normalizeRecipe,
  parseEditRecipe,
  resolveLook,
} from '@/lib/edit/recipe';

describe('edit recipe v1', () => {
  it('builds a complete default recipe', () => {
    const recipe = defaultEditRecipe();
    expect(recipe).toEqual({
      schemaVersion: 1,
      crop: { x: 0, y: 0, width: 1, height: 1 },
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      look: {
        preset: 'natural',
        exposure: 0,
        contrast: 0,
        saturation: 0,
        temperature: 0,
        tint: 0,
        sharpen: 0,
      },
    });
    expect(editRecipeV1Schema.parse({ schemaVersion: 1 })).toEqual(recipe);
  });

  it('fills optional fields from the defaults', () => {
    const parsed = parseEditRecipe({
      schemaVersion: 1,
      look: { preset: 'warm' },
    });
    expect(parsed.crop).toEqual(DEFAULT_CROP);
    expect(parsed.rotation).toBe(0);
    expect(parsed.look).toEqual({
      preset: 'warm',
      exposure: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
      tint: 0,
      sharpen: 0,
    });
  });

  it('requires schemaVersion 1 and rejects other versions', () => {
    expect(() => parseEditRecipe({})).toThrow(ZodError);
    expect(() => parseEditRecipe({ schemaVersion: 2 })).toThrow(ZodError);
    expect(() => parseEditRecipe({ schemaVersion: '1' })).toThrow(ZodError);
  });

  it('rejects invalid crops', () => {
    const base = { schemaVersion: 1 as const };
    expect(() =>
      parseEditRecipe({ ...base, crop: { x: 0.6, y: 0, width: 0.5, height: 1 } }),
    ).toThrow(ZodError);
    expect(() =>
      parseEditRecipe({ ...base, crop: { x: 0, y: 0.6, width: 1, height: 0.5 } }),
    ).toThrow(ZodError);
    expect(() => parseEditRecipe({ ...base, crop: { x: 0, y: 0, width: 0, height: 1 } })).toThrow(
      ZodError,
    );
    expect(() =>
      parseEditRecipe({ ...base, crop: { x: -0.1, y: 0, width: 0.5, height: 0.5 } }),
    ).toThrow(ZodError);
  });

  it('accepts only the four right-angle rotations', () => {
    for (const rotation of [0, 90, 180, 270]) {
      expect(parseEditRecipe({ schemaVersion: 1, rotation }).rotation).toBe(rotation);
    }
    expect(() => parseEditRecipe({ schemaVersion: 1, rotation: 45 })).toThrow(ZodError);
    expect(() => parseEditRecipe({ schemaVersion: 1, rotation: -90 })).toThrow(ZodError);
  });

  it('rejects out-of-range look values', () => {
    expect(() => parseEditRecipe({ schemaVersion: 1, look: { exposure: 2.5 } })).toThrow(ZodError);
    expect(() => parseEditRecipe({ schemaVersion: 1, look: { saturation: -101 } })).toThrow(
      ZodError,
    );
    expect(() => parseEditRecipe({ schemaVersion: 1, look: { sharpen: -1 } })).toThrow(ZodError);
  });

  it('exposes deterministic, modest preset offsets', () => {
    expect(LOOK_PRESET_OFFSETS.natural).toEqual({
      exposure: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
      tint: 0,
      sharpen: 0,
    });
    expect(LOOK_PRESET_OFFSETS.warm).toMatchObject({ temperature: 12, saturation: 4 });
    expect(LOOK_PRESET_OFFSETS.cool).toMatchObject({ temperature: -12 });
    expect(LOOK_PRESET_OFFSETS.film).toMatchObject({ contrast: -6, saturation: 8, tint: 3 });
    expect(LOOK_PRESET_OFFSETS.vivid).toMatchObject({ contrast: 8, saturation: 12 });
    expect(LOOK_PRESET_OFFSETS.mono).toMatchObject({ saturation: -100 });
  });

  it('adds preset offsets to explicit values and clamps', () => {
    expect(
      resolveLook({
        preset: 'warm',
        exposure: 0,
        contrast: 0,
        saturation: 0,
        temperature: 0,
        tint: 0,
        sharpen: 0,
      }),
    ).toMatchObject({ preset: 'warm', temperature: 12, saturation: 4 });

    // 95 + 12 clamps at 100.
    expect(
      resolveLook({
        preset: 'warm',
        exposure: 0,
        contrast: 0,
        saturation: 60,
        temperature: 95,
        tint: 0,
        sharpen: 0,
      }),
    ).toMatchObject({ temperature: 100, saturation: 64 });

    // Mono's -100 saturation is a floor.
    expect(
      resolveLook({
        preset: 'mono',
        exposure: 0,
        contrast: 0,
        saturation: -80,
        temperature: 0,
        tint: 0,
        sharpen: 0,
      }).saturation,
    ).toBe(-100);
  });

  it('folds presets into numeric fields and is idempotent', () => {
    const warm = parseEditRecipe({ schemaVersion: 1, look: { preset: 'warm' } });
    const normalized = normalizeRecipe(warm);
    expect(normalized.look).toMatchObject({
      preset: 'natural',
      temperature: 12,
      saturation: 4,
    });
    expect(normalizeRecipe(normalized)).toEqual(normalized);
  });

  it('defensively clamps a hand-built crop', () => {
    const recipe = defaultEditRecipe();
    const normalized = normalizeRecipe({
      ...recipe,
      crop: { x: 0.8, y: 0.9, width: 0.5, height: 0.5 },
    });
    expect(normalized.crop.x).toBeCloseTo(0.8);
    expect(normalized.crop.y).toBeCloseTo(0.9);
    expect(normalized.crop.width).toBeCloseTo(0.2);
    expect(normalized.crop.height).toBeCloseTo(0.1);
  });
});
