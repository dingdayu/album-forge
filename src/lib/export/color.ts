import 'server-only';

import sharp from 'sharp';

import type { ExportColorSpace } from './job-types';

const cache = new Map<ExportColorSpace, Buffer>();

/**
 * Extract the sRGB ICC profile bundled with libvips/lcms. This is the same
 * profile sharp embeds in exported page JPEGs, so PDF output intents and page
 * images refer to one colour space.
 */
export async function iccProfile(colorSpace: ExportColorSpace): Promise<Buffer> {
  const cached = cache.get(colorSpace);
  if (cached) return cached;
  const jpeg = await sharp({
    create: { width: 2, height: 2, channels: 3, background: '#ffffff' },
  })
    .withIccProfile(colorSpace)
    .jpeg()
    .toBuffer();
  const metadata = await sharp(jpeg).metadata();
  if (!metadata.icc) {
    throw new Error(`the runtime does not expose a ${colorSpace} ICC profile`);
  }
  const profile = Buffer.from(metadata.icc);
  cache.set(colorSpace, profile);
  return profile;
}

export function srgbIccProfile(): Promise<Buffer> {
  return iccProfile('srgb');
}
