import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { inspectImage, renderAiInput, renderDerivatives } from '@/lib/assets/image';
import { sanitizeFilename } from '@/lib/assets/service';

async function png(width = 8, height = 6): Promise<Uint8Array> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 200, g: 120, b: 60 },
    },
  })
    .png()
    .toBuffer();
}

describe('image pipeline', () => {
  it('reads real dimensions and MIME type', async () => {
    const info = await inspectImage(await png(8, 6));
    expect(info.mimeType).toBe('image/png');
    expect(info.extension).toBe('png');
    expect(info.widthPx).toBe(8);
    expect(info.heightPx).toBe(6);
    expect(info.capturedAt).toBeNull();
  });

  it('renders bounded WebP thumbnail and preview', async () => {
    const derivatives = await renderDerivatives(await png(1600, 800));
    expect(Array.from(derivatives.thumbnail).slice(0, 4)).toEqual([0x52, 0x49, 0x46, 0x46]);
    expect(Array.from(derivatives.preview).slice(0, 4)).toEqual([0x52, 0x49, 0x46, 0x46]);

    const thumb = await sharp(derivatives.thumbnail).metadata();
    expect(thumb.format).toBe('webp');
    expect(thumb.width).toBe(480);
    expect(thumb.height).toBe(240);
  });

  it('prepares a bounded JPEG for the VLM', async () => {
    const input = await renderAiInput(await png(3000, 1500), 1000);
    const meta = await sharp(input).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(1000);
  });

  it('rejects bytes that are not an image', async () => {
    await expect(inspectImage(new Uint8Array([1, 2, 3, 4]))).rejects.toMatchObject({
      code: 'unsupported_image',
    });
  });

  it('sanitizes display filenames without touching the original bytes', () => {
    expect(sanitizeFilename('../../evil<>?.jpg')).toBe('evil___.jpg');
    expect(sanitizeFilename('   ')).toBe('photo');
  });
});
