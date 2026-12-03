import { describe, expect, it } from 'vitest';

import { compareRgbBuffers, deltaE2000, srgbToLab, type Lab } from '@/lib/edit/delta-e';

// Sharma, Wu & Dalal (2005), supplementary test data. Values are the
// published CIEDE2000 results with kL = kC = kH = 1.
const SHARMA_PAIRS: Array<{ first: Lab; second: Lab; expected: number }> = [
  {
    first: { L: 50, a: 2.6772, b: -79.7751 },
    second: { L: 50, a: 0, b: -82.7485 },
    expected: 2.0425,
  },
  {
    first: { L: 50, a: 3.1571, b: -77.2803 },
    second: { L: 50, a: 0, b: -82.7485 },
    expected: 2.8615,
  },
  {
    first: { L: 50, a: 2.8361, b: -74.02 },
    second: { L: 50, a: 0, b: -82.7485 },
    expected: 3.4412,
  },
  {
    first: { L: 50, a: 0, b: 0 },
    second: { L: 50, a: -1, b: 2 },
    expected: 2.3669,
  },
  {
    first: { L: 50, a: 2.5, b: 0 },
    second: { L: 73, a: 25, b: -18 },
    expected: 27.1492,
  },
  {
    first: { L: 60.2574, a: -34.0099, b: 36.2677 },
    second: { L: 60.4626, a: -34.1751, b: 39.4387 },
    expected: 1.2644,
  },
  {
    first: { L: 22.7233, a: 20.0904, b: -46.694 },
    second: { L: 23.0331, a: 14.973, b: -42.5619 },
    expected: 2.0373,
  },
  {
    first: { L: 2.0776, a: 0.0795, b: -1.135 },
    second: { L: 0.9033, a: -0.0636, b: -0.5514 },
    expected: 0.9082,
  },
];

describe('CIEDE2000', () => {
  it.each(SHARMA_PAIRS)('matches Sharma reference pair %#', ({ first, second, expected }) => {
    expect(Math.abs(deltaE2000(first, second) - expected)).toBeLessThan(1e-4);
    expect(Math.abs(deltaE2000(second, first) - expected)).toBeLessThan(1e-4);
  });

  it('returns 0 for identical colours', () => {
    expect(deltaE2000({ L: 42, a: 7, b: -3 }, { L: 42, a: 7, b: -3 })).toBe(0);
  });

  it('orders differences sensibly', () => {
    const base = srgbToLab(120, 120, 120);
    const near = srgbToLab(130, 130, 130);
    const far = srgbToLab(220, 220, 220);
    expect(deltaE2000(base, near)).toBeLessThan(deltaE2000(base, far));
    expect(deltaE2000(base, far)).toBeGreaterThan(20);
  });

  it('maps sRGB primaries and neutrals into Lab', () => {
    const black = srgbToLab(0, 0, 0);
    const white = srgbToLab(255, 255, 255);
    expect(black.L).toBeCloseTo(0, 6);
    expect(white.L).toBeCloseTo(100, 4);
    expect(white.a).toBeCloseTo(0, 3);
    expect(white.b).toBeCloseTo(0, 3);

    const red = srgbToLab(255, 0, 0);
    expect(red.L).toBeGreaterThan(50);
    expect(red.a).toBeGreaterThan(70);
  });
});

describe('compareRgbBuffers', () => {
  it('reports zero for identical buffers', () => {
    const buffer = Uint8Array.from([10, 20, 30, 40, 50, 60]);
    expect(compareRgbBuffers(buffer, buffer)).toEqual({
      mean: 0,
      p95: 0,
      max: 0,
      samples: 2,
    });
  });

  it('computes mean/p95/max across pixels', () => {
    // Three black pixels and one white pixel -> p95 is the maximum (nearest rank).
    const allBlack = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const oneWhite = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255]);
    const stats = compareRgbBuffers(allBlack, oneWhite);
    expect(stats.samples).toBe(4);
    expect(stats.max).toBeGreaterThan(50);
    expect(stats.p95).toBeCloseTo(stats.max, 6);
    expect(stats.mean).toBeCloseTo(stats.max / 4, 6);
  });

  it('ignores alpha', () => {
    const a = Uint8Array.from([10, 20, 30, 255, 40, 50, 60, 0]);
    const b = Uint8Array.from([10, 20, 30, 0, 40, 50, 60, 255]);
    expect(compareRgbBuffers(a, b, 4)).toMatchObject({ mean: 0, p95: 0, max: 0 });
  });

  it('supports single-channel grayscale buffers', () => {
    expect(compareRgbBuffers(Uint8Array.from([0, 0]), Uint8Array.from([0, 0]), 1).max).toBe(0);
    expect(compareRgbBuffers(Uint8Array.from([0]), Uint8Array.from([255]), 1).max).toBeGreaterThan(
      50,
    );
  });

  it('rejects mismatched buffers', () => {
    expect(() => compareRgbBuffers(Uint8Array.from([1, 2, 3]), Uint8Array.from([1, 2]))).toThrow(
      /lengths differ/,
    );
  });
});

describe('sRGB dark-colour linear segment', () => {
  it('keeps Lab lightness continuous near the epsilon threshold', () => {
    const dark = srgbToLab(29, 22, 16);
    expect(dark.L).toBeGreaterThan(7);
    expect(dark.L).toBeLessThan(9);
    expect(Math.abs(dark.a)).toBeLessThan(5);
    expect(Math.abs(dark.b)).toBeLessThan(7);
  });

  it('does not explode for two almost identical dark pixels', () => {
    const left = srgbToLab(29, 22, 16);
    const right = srgbToLab(28, 24, 15);
    expect(deltaE2000(left, right)).toBeLessThan(5);
  });
});
