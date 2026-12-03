import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const assetState = vi.hoisted(() => ({
  bytes: new Uint8Array(0),
  mimeType: 'image/png',
  filename: 'synthetic.png',
}));

const storageState = vi.hoisted(() => ({
  objects: new Map<string, Uint8Array>(),
  puts: 0,
}));

vi.mock('@/lib/assets/service', () => ({
  readAssetContent: async () => ({
    bytes: assetState.bytes,
    mimeType: assetState.mimeType,
    filename: assetState.filename,
  }),
}));

vi.mock('@/lib/storage', async () => {
  const { ObjectNotFoundError } = await import('@/lib/storage/types');
  return {
    getStorage: () => ({
      kind: 'local' as const,
      get: async (key: string) => {
        const value = storageState.objects.get(key);
        if (!value) {
          throw new ObjectNotFoundError(key);
        }
        return value;
      },
      put: async (key: string, data: Uint8Array) => {
        storageState.objects.set(key, data);
        storageState.puts += 1;
        return {
          key,
          sizeBytes: data.byteLength,
          contentType: 'image/webp',
          etag: null,
          lastModified: null,
          metadata: {},
        };
      },
      delete: async (key: string) => {
        storageState.objects.delete(key);
      },
    }),
  };
});

import { EDIT_PROXY_MAX_DIMENSION, editProxyStorageKey, ensureEditProxy } from '@/lib/edit/proxy';
import { defaultEditRecipe, parseEditRecipe } from '@/lib/edit/recipe';
import { renderEditedImage, renderProofReport } from '@/lib/edit/render';

async function solid(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();
}

async function quadrants(): Promise<Buffer> {
  const width = 20;
  const height = 10;
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3;
      const left = x < width / 2;
      data[offset] = left ? 255 : 0;
      data[offset + 1] = 0;
      data[offset + 2] = left ? 0 : 255;
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
}

async function cornerBlocks(): Promise<Buffer> {
  const width = 20;
  const height = 20;
  const data = Buffer.alloc(width * height * 3);
  const colors: Array<[number, number, number]> = [
    [255, 0, 0], // top-left
    [0, 255, 0], // top-right
    [0, 0, 255], // bottom-left
    [255, 255, 255], // bottom-right
  ];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const quadrant = (y < height / 2 ? 0 : 2) + (x < width / 2 ? 0 : 1);
      const offset = (y * width + x) * 3;
      const color = colors[quadrant] as [number, number, number];
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
}

async function gradient(width: number, height: number): Promise<Buffer> {
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3;
      data[offset] = Math.round((x / Math.max(1, width - 1)) * 255);
      data[offset + 1] = Math.round((y / Math.max(1, height - 1)) * 255);
      data[offset + 2] = 128;
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
}

async function decode(bytes: Uint8Array): Promise<{
  data: Buffer;
  width: number;
  height: number;
  channels: number;
}> {
  const { data, info } = await sharp(bytes)
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

function pixel(
  raw: { data: Buffer; channels: number },
  width: number,
  x: number,
  y: number,
): [number, number, number] {
  const offset = (y * width + x) * raw.channels;
  if (raw.channels === 1) {
    const value = raw.data[offset] as number;
    return [value, value, value];
  }
  return [
    raw.data[offset] as number,
    raw.data[offset + 1] as number,
    raw.data[offset + 2] as number,
  ];
}

function meanLuma(raw: { data: Buffer; channels: number }): number {
  const pixels = raw.data.length / raw.channels;
  let total = 0;
  for (let index = 0; index < pixels; index += 1) {
    const offset = index * raw.channels;
    total +=
      0.2126 * (raw.data[offset] as number) +
      0.7152 * (raw.data[offset + (raw.channels === 1 ? 0 : 1)] as number) +
      0.0722 * (raw.data[offset + (raw.channels === 1 ? 0 : 2)] as number);
  }
  return total / pixels;
}

describe('renderEditedImage', () => {
  it('keeps dimensions and colour for the neutral recipe', async () => {
    const input = await solid(40, 30, 200, 120, 60);
    const output = await renderEditedImage(input, defaultEditRecipe(), {
      maxDimension: 200,
      format: 'jpeg',
    });
    expect(output.mimeType).toBe('image/jpeg');
    expect(output.width).toBe(40);
    expect(output.height).toBe(30);

    const raw = await decode(output.bytes);
    const [r, g, b] = pixel(raw, raw.width, 20, 15);
    expect(r).toBeCloseTo(200, -1);
    expect(g).toBeCloseTo(120, -1);
    expect(b).toBeCloseTo(60, -1);
  });

  it('applies EXIF-relative rotation and swaps dimensions', async () => {
    const input = await solid(12, 8, 100, 150, 200);
    const recipe = parseEditRecipe({ schemaVersion: 1, rotation: 90 });
    const output = await renderEditedImage(input, recipe, { maxDimension: 200, format: 'jpeg' });
    expect(output.width).toBe(8);
    expect(output.height).toBe(12);
  });

  it('extracts a normalised crop with integer rounding', async () => {
    const input = await solid(40, 20, 10, 20, 30);
    const recipe = parseEditRecipe({
      schemaVersion: 1,
      crop: { x: 0.25, y: 0, width: 0.5, height: 1 },
    });
    const output = await renderEditedImage(input, recipe, { maxDimension: 200, format: 'jpeg' });
    expect(output.width).toBe(20);
    expect(output.height).toBe(20);
  });

  it('mirrors horizontally', async () => {
    const input = await quadrants();
    const recipe = parseEditRecipe({ schemaVersion: 1, flipHorizontal: true });
    const output = await renderEditedImage(input, recipe, { maxDimension: 200, format: 'jpeg' });
    const raw = await decode(output.bytes);
    const [leftR, , leftB] = pixel(raw, raw.width, 2, 5);
    const [rightR, , rightB] = pixel(raw, raw.width, 17, 5);
    expect(leftB).toBeGreaterThan(leftR);
    expect(rightR).toBeGreaterThan(rightB);
  });

  it('honours EXIF orientation before applying a crop', async () => {
    const base = await sharp({
      create: { width: 12, height: 8, channels: 3, background: { r: 40, g: 80, b: 120 } },
    })
      .jpeg()
      .toBuffer();
    const input = await sharp(base).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect((await sharp(input).metadata()).orientation).toBe(6);

    const recipe = parseEditRecipe({
      schemaVersion: 1,
      crop: { x: 0, y: 0, width: 1, height: 0.5 },
    });
    const output = await renderEditedImage(input, recipe, { maxDimension: 200, format: 'jpeg' });
    // Orientation 6 turns 12x8 into 8x12; the half-height crop then yields 8x6.
    expect(output.width).toBe(8);
    expect(output.height).toBe(6);
  });

  it('applies rotation before flips (180° + horizontal flip = vertical flip)', async () => {
    const input = await cornerBlocks();
    const recipe = parseEditRecipe({
      schemaVersion: 1,
      rotation: 180,
      flipHorizontal: true,
    });
    const output = await renderEditedImage(input, recipe, { maxDimension: 200, format: 'jpeg' });
    const raw = await decode(output.bytes);

    const [topLeftR, , topLeftB] = pixel(raw, raw.width, 5, 5);
    const [topRightR, topRightG, topRightB] = pixel(raw, raw.width, 15, 5);
    const [bottomLeftR, , bottomLeftB] = pixel(raw, raw.width, 5, 15);
    const [bottomRightR, bottomRightG] = pixel(raw, raw.width, 15, 15);

    // rotate 180 then flip horizontally == flip vertically of the original:
    // red moves top-left -> bottom-left, green top-right -> bottom-right,
    // blue bottom-left -> top-left, white bottom-right -> top-right.
    expect(bottomLeftR).toBeGreaterThan(200);
    expect(bottomLeftB).toBeLessThan(60);
    expect(bottomRightG).toBeGreaterThan(200);
    expect(bottomRightR).toBeLessThan(60);
    expect(topLeftB).toBeGreaterThan(200);
    expect(topLeftR).toBeLessThan(60);
    expect(topRightR).toBeGreaterThan(200);
    expect(topRightG).toBeGreaterThan(200);
    expect(topRightB).toBeGreaterThan(200);
  });

  it('renders the mono preset with equal RGB channels', async () => {
    const input = await solid(30, 20, 200, 60, 40);
    const recipe = parseEditRecipe({ schemaVersion: 1, look: { preset: 'mono' } });
    const output = await renderEditedImage(input, recipe, { maxDimension: 200, format: 'jpeg' });
    const raw = await decode(output.bytes);
    const [r, g, b] = pixel(raw, raw.width, 15, 10);
    expect(Math.abs(r - g)).toBeLessThanOrEqual(1);
    expect(Math.abs(g - b)).toBeLessThanOrEqual(1);
  });

  it('brightens with positive exposure', async () => {
    const input = await solid(20, 20, 128, 128, 128);
    const neutral = await renderEditedImage(input, defaultEditRecipe(), {
      maxDimension: 100,
      format: 'jpeg',
    });
    const bright = await renderEditedImage(
      input,
      parseEditRecipe({ schemaVersion: 1, look: { exposure: 1 } }),
      { maxDimension: 100, format: 'jpeg' },
    );
    const neutralLuma = meanLuma(await decode(neutral.bytes));
    const brightLuma = meanLuma(await decode(bright.bytes));
    expect(brightLuma).toBeGreaterThan(neutralLuma + 20);
  });

  it('bounds the long edge without enlarging', async () => {
    const input = await solid(100, 50, 10, 10, 10);
    const output = await renderEditedImage(input, defaultEditRecipe(), {
      maxDimension: 25,
      format: 'jpeg',
    });
    expect(output.width).toBe(25);
    expect(output.height).toBeGreaterThanOrEqual(12);
    expect(output.height).toBeLessThanOrEqual(13);
  });

  it('can emit WebP', async () => {
    const input = await solid(10, 10, 1, 2, 3);
    const output = await renderEditedImage(input, defaultEditRecipe(), {
      maxDimension: 100,
      format: 'webp',
    });
    expect(output.mimeType).toBe('image/webp');
    expect(Array.from(output.bytes.slice(0, 4))).toEqual([0x52, 0x49, 0x46, 0x46]);
  });
});

describe('edit proxy caching', () => {
  beforeEach(() => {
    storageState.objects.clear();
    storageState.puts = 0;
  });

  it('renders once, stores under a fixed key and reuses the object', async () => {
    assetState.bytes = new Uint8Array(await solid(3000, 1500, 30, 60, 90));

    const first = await ensureEditProxy('cache-asset');
    expect(first.cached).toBe(false);
    expect(first.mimeType).toBe('image/webp');
    expect(first.width).toBe(EDIT_PROXY_MAX_DIMENSION);
    expect(storageState.objects.has(editProxyStorageKey('cache-asset'))).toBe(true);
    const writesAfterFirst = storageState.puts;

    const second = await ensureEditProxy('cache-asset');
    expect(second.cached).toBe(true);
    expect(storageState.puts).toBe(writesAfterFirst);
    expect(Buffer.from(second.bytes)).toEqual(Buffer.from(first.bytes));
  });
});

describe('proof report', () => {
  beforeEach(() => {
    storageState.objects.clear();
    storageState.puts = 0;
  });

  it('measures finite CIEDE2000 and geometry between original and proxy', async () => {
    assetState.bytes = new Uint8Array(await gradient(600, 400));

    const report = await renderProofReport('report-asset', defaultEditRecipe(), {
      sampleSize: 256,
    });

    expect(report.schemaVersion).toBe(1);
    expect(report.sampleSize).toBe(256);
    expect(report.source).toBe('original');
    expect(report.proxy.width).toBe(256);
    expect(report.proxy.height).toBeGreaterThanOrEqual(170);
    expect(report.proxy.height).toBeLessThanOrEqual(171);
    expect(report.geometry.width).toBe(report.proxy.width);
    expect(report.geometry.aspectDelta).toBeLessThan(0.01);
    expect(report.renderMs).toBeGreaterThanOrEqual(0);

    expect(Number.isFinite(report.deltaE.mean)).toBe(true);
    expect(Number.isFinite(report.deltaE.p95)).toBe(true);
    expect(Number.isFinite(report.deltaE.max)).toBe(true);
    expect(report.deltaE.mean).toBeGreaterThanOrEqual(0);
    expect(report.deltaE.mean).toBeLessThan(5);
    expect(report.deltaE.p95).toBeLessThan(10);
    expect(report.deltaE.max).toBeLessThan(20);
  });
});
