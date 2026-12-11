import { describe, expect, it } from 'vitest';

import {
  MAX_FRAMES,
  albumCreateSchema,
  albumUpdateSchema,
  assertFrameBounds,
  frameInputSchema,
  pageUpdateSchema,
  textInputSchema,
  validateFrames,
} from '@/lib/albums/schemas';
import {
  BUILTIN_TEMPLATES,
  getTemplate,
  listTemplates,
  mergeTemplateFramesWithAssets,
} from '@/lib/albums/templates';

const EXPECTED_SLUGS = [
  'a4-portrait-4x6-grid',
  'a4-portrait-nine-grid',
  'album-33-nine-grid',
  'album-33-nine-grid-4cun',
  'square-12-nine-grid',
  'square-12-feature',
  'square-12-mixed',
  'a4-landscape-feature',
  'square-10-freeform',
  'a4-portrait-blank',
] as const;

describe('built-in layout templates', () => {
  it('ships at least ten templates with unique slugs', () => {
    expect(BUILTIN_TEMPLATES.length).toBeGreaterThanOrEqual(8);
    const slugs = BUILTIN_TEMPLATES.map((template) => template.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(new Set(slugs)).toEqual(new Set(EXPECTED_SLUGS));
  });

  it('matches the expected frame counts', () => {
    const counts = Object.fromEntries(
      BUILTIN_TEMPLATES.map((template) => [template.slug, template.frameCount]),
    );
    expect(counts).toEqual({
      'a4-portrait-4x6-grid': 4,
      'a4-portrait-nine-grid': 9,
      'album-33-nine-grid': 9,
      'album-33-nine-grid-4cun': 9,
      'square-12-nine-grid': 9,
      'square-12-feature': 3,
      'square-12-mixed': 5,
      'a4-landscape-feature': 3,
      'square-10-freeform': 4,
      'a4-portrait-blank': 0,
    });
  });

  it.each(BUILTIN_TEMPLATES)('$slug has valid physical and normalized geometry', (template) => {
    expect(template.version).toBe(1);
    expect(template.pageWidthMm).toBeGreaterThan(0);
    expect(template.pageHeightMm).toBeGreaterThan(0);
    expect(template.pageWidthMm).toBeLessThanOrEqual(2000);
    expect(template.pageHeightMm).toBeLessThanOrEqual(2000);
    expect(['portrait', 'landscape']).toContain(template.orientation);
    expect(['grid', 'mixed', 'feature', 'freeform', 'blank']).toContain(template.category);
    expect(template.frameCount).toBe(template.frames.length);
    expect(template.frames.length).toBeLessThanOrEqual(MAX_FRAMES);

    for (const frame of template.frames) {
      expect(Number.isFinite(frame.x)).toBe(true);
      expect(Number.isFinite(frame.y)).toBe(true);
      expect(Number.isFinite(frame.width)).toBe(true);
      expect(Number.isFinite(frame.height)).toBe(true);
      expect(frame.x).toBeGreaterThanOrEqual(0);
      expect(frame.y).toBeGreaterThanOrEqual(0);
      expect(frame.width).toBeGreaterThan(0);
      expect(frame.height).toBeGreaterThan(0);
      expect(frame.x + frame.width).toBeLessThanOrEqual(1 + 1e-6);
      expect(frame.y + frame.height).toBeLessThanOrEqual(1 + 1e-6);
      expect(frame.paddingMm ?? 0).toBeGreaterThanOrEqual(0);

      expect(() => assertFrameBounds(frame)).not.toThrow();
      expect(validateFrames([frame])).toEqual({ valid: true, errors: [] });

      if (frame.photoWidthMm !== null && frame.photoWidthMm !== undefined) {
        expect(frame.photoWidthMm).toBeGreaterThan(0);
        expect(frame.photoWidthMm).toBeLessThanOrEqual(template.pageWidthMm);
      }
      if (frame.photoHeightMm !== null && frame.photoHeightMm !== undefined) {
        expect(frame.photoHeightMm).toBeGreaterThan(0);
        expect(frame.photoHeightMm).toBeLessThanOrEqual(template.pageHeightMm);
      }
    }
  });

  it('covers every category and both orientations', () => {
    const categories = new Set(BUILTIN_TEMPLATES.map((template) => template.category));
    expect(categories).toEqual(new Set(['grid', 'mixed', 'feature', 'freeform', 'blank']));
    expect(listTemplates({ orientation: 'landscape' }).map((item) => item.slug)).toContain(
      'a4-landscape-feature',
    );
    expect(listTemplates({ category: 'grid' }).every((item) => item.category === 'grid')).toBe(
      true,
    );
  });

  it('ships the 33 × 33.9 cm nine-grid for individual 4-inch prints', () => {
    const template = getTemplate('album-33-nine-grid');
    expect(template).not.toBeNull();
    expect(template?.pageWidthMm).toBe(330);
    expect(template?.pageHeightMm).toBe(339);
    expect(template?.category).toBe('grid');
    expect(template?.frameCount).toBe(9);

    const widths = new Set(template?.frames.map((frame) => frame.width.toFixed(6)));
    const heights = new Set(template?.frames.map((frame) => frame.height.toFixed(6)));
    expect(widths.size).toBe(1);
    expect(heights.size).toBe(1);
    for (const frame of template?.frames ?? []) {
      expect(frame.photoWidthMm).toBeGreaterThan(90);
      expect(frame.photoHeightMm).toBeGreaterThan(90);
    }
  });

  it('ships an exact 4-inch nine-grid whose openings match the print size', () => {
    const template = getTemplate('album-33-nine-grid-4cun');
    expect(template).not.toBeNull();
    expect(template?.pageWidthMm).toBe(330);
    expect(template?.pageHeightMm).toBe(339);
    expect(template?.frameCount).toBe(9);
    for (const frame of template?.frames ?? []) {
      expect(frame.photoWidthMm).toBeCloseTo(76.2, 6);
      expect(frame.photoHeightMm).toBeCloseTo(101.6, 6);
      expect(frame.width * (template?.pageWidthMm ?? 1)).toBeCloseTo(76.2, 3);
      expect(frame.height * (template?.pageHeightMm ?? 1)).toBeCloseTo(101.6, 3);
    }
  });

  it('returns template details by slug and null for unknown slugs', () => {
    const template = getTemplate('a4-portrait-nine-grid');
    expect(template).not.toBeNull();
    expect(template?.frames).toHaveLength(9);
    expect(template?.pageWidthMm).toBe(210);
    expect(getTemplate('does-not-exist')).toBeNull();

    const summaries = listTemplates();
    expect(summaries.length).toBeGreaterThanOrEqual(8);
    expect(summaries.every((summary) => !('frames' in summary))).toBe(true);
  });
});

describe('frame bounds helpers', () => {
  it('accepts frames inside the page and rejects overflow', () => {
    expect(validateFrames([])).toEqual({ valid: true, errors: [] });
    expect(validateFrames([{ x: 0, y: 0, width: 1, height: 1 }]).valid).toBe(true);

    const result = validateFrames([{ x: 0.6, y: 0.9, width: 0.5, height: 0.2 }]);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
  });

  it('rejects non-finite, zero-size and negative geometry', () => {
    expect(validateFrames([{ x: Number.NaN, y: 0, width: 0.5, height: 0.5 }]).valid).toBe(false);
    expect(validateFrames([{ x: 0, y: 0, width: 0, height: 0.5 }]).valid).toBe(false);
    expect(validateFrames([{ x: -0.1, y: 0, width: 0.5, height: 0.5 }]).valid).toBe(false);
    expect(() => assertFrameBounds({ x: 0.8, y: 0, width: 0.5, height: 0.5 })).toThrow();
  });
});

describe('Zod request schemas', () => {
  it('accepts a minimal album create and trims the name', () => {
    const parsed = albumCreateSchema.parse({ name: '  Summer 2026  ' });
    expect(parsed.name).toBe('Summer 2026');
  });

  it('accepts a full album create with a template', () => {
    const parsed = albumCreateSchema.parse({
      name: 'Iceland',
      description: 'Two weeks in the north',
      orientation: 'landscape',
      pageWidthMm: 297,
      pageHeightMm: 210,
      dpi: 300,
      bleedMm: 3,
      safeMarginMm: 5,
      templateSlug: 'a4-landscape-feature',
    });
    expect(parsed.templateSlug).toBe('a4-landscape-feature');
    expect(parsed.dpi).toBe(300);
  });

  it('rejects an empty name', () => {
    expect(() => albumCreateSchema.parse({ name: '' })).toThrow();
    expect(() => albumCreateSchema.parse({ name: '   ' })).toThrow();
    expect(() => albumCreateSchema.parse({ name: 'x'.repeat(161) })).toThrow();
  });

  it('rejects invalid page dimensions', () => {
    expect(() => albumCreateSchema.parse({ name: 'A', pageWidthMm: -1 })).toThrow();
    expect(() => albumCreateSchema.parse({ name: 'A', pageWidthMm: 0 })).toThrow();
    expect(() => albumCreateSchema.parse({ name: 'A', pageHeightMm: 2001 })).toThrow();
  });

  it('enforces the DPI, bleed and safe-margin ranges', () => {
    expect(() => albumCreateSchema.parse({ name: 'A', dpi: 71 })).toThrow();
    expect(() => albumCreateSchema.parse({ name: 'A', dpi: 1201 })).toThrow();
    expect(albumCreateSchema.parse({ name: 'A', dpi: 72 }).dpi).toBe(72);
    expect(albumCreateSchema.parse({ name: 'A', dpi: 1200 }).dpi).toBe(1200);
    expect(() => albumCreateSchema.parse({ name: 'A', bleedMm: -1 })).toThrow();
    expect(() => albumCreateSchema.parse({ name: 'A', bleedMm: 51 })).toThrow();
    expect(() => albumCreateSchema.parse({ name: 'A', safeMarginMm: -1 })).toThrow();
    expect(() => albumCreateSchema.parse({ name: 'A', safeMarginMm: 51 })).toThrow();
  });

  it('rejects frames outside the page and zero-size frames', () => {
    expect(() => frameInputSchema.parse({ x: 0.75, y: 0, width: 0.5, height: 0.2 })).toThrow();
    expect(() =>
      pageUpdateSchema.parse({ frames: [{ x: 0, y: 0.9, width: 0.2, height: 0.2 }] }),
    ).toThrow();
    expect(() =>
      pageUpdateSchema.parse({ frames: [{ x: 0, y: 0, width: 0, height: 0.2 }] }),
    ).toThrow();
    expect(() =>
      pageUpdateSchema.parse({ frames: [{ x: -0.01, y: 0, width: 0.2, height: 0.2 }] }),
    ).toThrow();
  });

  it('accepts a valid page layout', () => {
    const parsed = pageUpdateSchema.parse({
      name: 'Spread 1',
      background: { color: '#fff' },
      frames: [
        { x: 0, y: 0, width: 0.5, height: 1, paddingMm: 2, zIndex: 0 },
        { assetId: null, x: 0.5, y: 0, width: 0.5, height: 1, locked: true },
      ],
      texts: [{ kind: 'caption', content: 'Reykjavík', positionX: 0.1, positionY: 0.1 }],
    });
    expect(parsed.frames).toHaveLength(2);
    expect(parsed.texts?.[0]?.kind).toBe('caption');
  });

  it('caps frame and text arrays', () => {
    const frames = Array.from({ length: MAX_FRAMES + 1 }, () => ({
      x: 0,
      y: 0,
      width: 0.1,
      height: 0.1,
    }));
    expect(() => pageUpdateSchema.parse({ frames })).toThrow();

    const texts = Array.from({ length: 201 }, () => ({ kind: 'free', content: 'x' }));
    expect(() => pageUpdateSchema.parse({ texts })).toThrow();
  });

  it('rejects invalid text kinds and normalized positions', () => {
    expect(() => textInputSchema.parse({ kind: 'bogus', content: 'x' })).toThrow();
    expect(() =>
      textInputSchema.parse({ kind: 'caption', content: 'x', positionX: 1.5 }),
    ).toThrow();
    expect(() => textInputSchema.parse({ kind: 'caption', content: 'x', width: 0 })).toThrow();
    expect(textInputSchema.parse({ kind: 'date', content: '' }).kind).toBe('date');
  });

  it('validates the album revision patch and status enum', () => {
    expect(albumUpdateSchema.parse({ revision: 1 }).revision).toBe(1);
    expect(albumUpdateSchema.parse({ revision: 2, status: 'printed' }).status).toBe('printed');
    expect(() => albumUpdateSchema.parse({ revision: 0 })).toThrow();
    expect(() => albumUpdateSchema.parse({ revision: 1, status: 'active' })).toThrow();
    expect(() => albumUpdateSchema.parse({ revision: 1, name: '   ' })).toThrow();
  });
});

describe('frame edit recipes', () => {
  const pageFrame = { x: 0, y: 0, width: 1, height: 1 };
  const validRecipe = {
    schemaVersion: 1,
    crop: { x: 0.1, y: 0.05, width: 0.8, height: 0.9 },
    rotation: 90,
    flipHorizontal: true,
    flipVertical: false,
    look: {
      preset: 'warm',
      exposure: 0.5,
      contrast: 10,
      saturation: 5,
      temperature: 8,
      tint: -4,
      sharpen: 20,
    },
  };

  it('accepts a valid EditRecipeV1', () => {
    const parsed = frameInputSchema.parse({ ...pageFrame, recipe: validRecipe });
    expect(parsed.recipe).toEqual(validRecipe);
  });

  it('accepts recipe: null and a frame without a recipe', () => {
    expect(frameInputSchema.parse({ ...pageFrame, recipe: null }).recipe).toBeNull();
    expect(frameInputSchema.parse(pageFrame).recipe).toBeUndefined();
  });

  it('rejects an unknown recipe version', () => {
    expect(() =>
      frameInputSchema.parse({ ...pageFrame, recipe: { ...validRecipe, schemaVersion: 2 } }),
    ).toThrow();
  });

  it('rejects invalid crop, rotation and look ranges', () => {
    expect(() =>
      frameInputSchema.parse({
        ...pageFrame,
        recipe: { ...validRecipe, crop: { x: 0.6, y: 0, width: 0.6, height: 1 } },
      }),
    ).toThrow();
    expect(() =>
      frameInputSchema.parse({
        ...pageFrame,
        recipe: { ...validRecipe, crop: { x: 0, y: 0, width: 0, height: 1 } },
      }),
    ).toThrow();
    expect(() =>
      frameInputSchema.parse({ ...pageFrame, recipe: { ...validRecipe, rotation: 45 } }),
    ).toThrow();
    expect(() =>
      frameInputSchema.parse({
        ...pageFrame,
        recipe: { ...validRecipe, look: { ...validRecipe.look, exposure: 3 } },
      }),
    ).toThrow();
    expect(() =>
      frameInputSchema.parse({
        ...pageFrame,
        recipe: { ...validRecipe, look: { ...validRecipe.look, saturation: -101 } },
      }),
    ).toThrow();
    expect(() =>
      frameInputSchema.parse({
        ...pageFrame,
        recipe: { ...validRecipe, look: { ...validRecipe.look, preset: 'sepia' } },
      }),
    ).toThrow();
  });
});

describe('template swaps preserve placed photos', () => {
  const templateFrames = [
    { assetId: null, x: 0, y: 0, width: 0.5, height: 0.5 },
    { assetId: null, x: 0.5, y: 0, width: 0.5, height: 0.5 },
    { assetId: null, x: 0, y: 0.5, width: 0.5, height: 0.5 },
  ];

  it('maps existing assets to template frames by order', () => {
    const merged = mergeTemplateFramesWithAssets(templateFrames, ['asset-a', 'asset-b']);
    expect(merged.map((frame) => frame.assetId)).toEqual(['asset-a', 'asset-b', null]);
  });

  it('leaves missing placements empty', () => {
    const merged = mergeTemplateFramesWithAssets(templateFrames, [null, undefined]);
    expect(merged.map((frame) => frame.assetId)).toEqual([null, null, null]);
  });

  it('drops surplus placements when the template has fewer frames', () => {
    const merged = mergeTemplateFramesWithAssets(templateFrames.slice(0, 2), [
      'asset-a',
      'asset-b',
      'asset-c',
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.map((frame) => frame.assetId)).toEqual(['asset-a', 'asset-b']);
  });

  it('honours an explicit asset on the template frame and does not mutate input', () => {
    const explicit = [{ assetId: 'template-asset', x: 0, y: 0, width: 1, height: 1 }];
    const merged = mergeTemplateFramesWithAssets(explicit, ['page-asset']);
    expect(merged[0]?.assetId).toBe('template-asset');
    expect(explicit[0]?.assetId).toBe('template-asset');
  });
});
