import { describe, expect, it } from 'vitest';

import { summarizePages, validatePage } from '@/lib/export/validation';
import type { PageValidationInput } from '@/lib/export/validation';

const frame = {
  id: 'frame-1',
  position: 0,
  assetId: 'asset-1',
  x: 0.1,
  y: 0.1,
  width: 0.4,
  height: 0.4,
  photoWidthMm: 80,
  photoHeightMm: 80,
  assetWidthPx: 3000,
  assetHeightPx: 3000,
};

function page(overrides: Partial<PageValidationInput> = {}): PageValidationInput {
  return {
    pageId: 'page-1',
    position: 0,
    pageWidthMm: 210,
    pageHeightMm: 297,
    safeMarginMm: 5,
    frames: [frame],
    textCount: 0,
    ...overrides,
  };
}

describe('export page validation', () => {
  it('accepts a well-formed page', () => {
    const result = validatePage(page());
    expect(result.issues).toEqual([]);
    expect(result.metrics.photoCount).toBe(1);
    expect(result.metrics.minEffectiveDpi).toBeGreaterThan(900);
  });

  it('warns for empty frames and pages', () => {
    expect(validatePage(page({ frames: [] })).issues.map((issue) => issue.code)).toContain(
      'empty_page',
    );
    expect(
      validatePage(page({ frames: [{ ...frame, assetId: null }] })).issues.map(
        (issue) => issue.code,
      ),
    ).toContain('empty_frame');
  });

  it('errors when a placed asset cannot be read', () => {
    const result = validatePage(
      page({ frames: [{ ...frame, assetWidthPx: null, assetHeightPx: null }] }),
    );
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'missing_asset', severity: 'error' }),
      ]),
    );
  });

  it('flags low effective DPI', () => {
    const warning = validatePage(
      page({ frames: [{ ...frame, assetWidthPx: 600, assetHeightPx: 600 }] }),
    );
    expect(warning.metrics.minEffectiveDpi).toBeLessThan(200);
    expect(warning.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'low_effective_dpi' })]),
    );

    const error = validatePage(
      page({ frames: [{ ...frame, assetWidthPx: 300, assetHeightPx: 300 }] }),
    );
    expect(error.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'low_effective_dpi', severity: 'error' }),
      ]),
    );
  });

  it('warns for overlap and safe margin, not for text', () => {
    const result = validatePage(
      page({
        textCount: 2,
        frames: [frame, { ...frame, id: 'frame-2', x: 0.2, y: 0.2 }],
      }),
    );
    const codes = result.issues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining(['frame_overlap']));
    expect(codes).not.toContain('text_not_rendered');
    expect(result.metrics.overlapCount).toBe(1);

    const safe = validatePage(page({ frames: [{ ...frame, x: 0, y: 0 }] }));
    expect(safe.issues.map((issue) => issue.code)).toContain('outside_safe_area');
  });

  it('accepts pages with text elements', () => {
    const result = validatePage(page({ textCount: 3 }));
    expect(result.issues).toEqual([]);
  });

  it('counts errors and warnings across pages', () => {
    const clean = validatePage(page());
    const bad = validatePage(page({ frames: [] }));
    expect(summarizePages([clean, bad])).toEqual({ errors: 0, warnings: 1, pages: 2 });
  });
});
