import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { compareRenderedImages } from '@/lib/export/soft-proof';

describe('soft proof comparison', () => {
  it('reports zero delta for identical renders', async () => {
    const image = await sharp({
      create: { width: 16, height: 16, channels: 3, background: '#3366aa' },
    })
      .jpeg()
      .toBuffer();
    const result = await compareRenderedImages(new Uint8Array(image), new Uint8Array(image));
    expect(result.width).toBe(16);
    expect(result.height).toBe(16);
    expect(result.deltaE.max).toBe(0);
  });

  it('reports a delta for different colours', async () => {
    const red = await sharp({
      create: { width: 16, height: 16, channels: 3, background: '#ff0000' },
    })
      .jpeg()
      .toBuffer();
    const blue = await sharp({
      create: { width: 16, height: 16, channels: 3, background: '#0000ff' },
    })
      .jpeg()
      .toBuffer();
    const result = await compareRenderedImages(new Uint8Array(red), new Uint8Array(blue));
    expect(result.deltaE.mean).toBeGreaterThan(10);
  });
});
