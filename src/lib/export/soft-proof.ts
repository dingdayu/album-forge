import 'server-only';

import sharp from 'sharp';

import { compareRgbBuffers, type DeltaEStats } from '@/lib/edit/delta-e';
import { AppError } from '@/lib/errors';

import { renderExportPage } from './service';

export interface SoftProofReport {
  pageId: string;
  dpi: number;
  width: number;
  height: number;
  deltaE: DeltaEStats;
  checkedAt: string;
}

/** Decode two JPEG renders and normalise them to the same RGB raw buffer. */
export async function compareRenderedImages(
  a: Uint8Array,
  b: Uint8Array,
): Promise<{ width: number; height: number; deltaE: DeltaEStats }> {
  const [left, right] = await Promise.all([
    sharp(a).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }),
    sharp(b).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }),
  ]);
  if (left.info.width !== right.info.width || left.info.height !== right.info.height) {
    throw new AppError(422, 'soft_proof_size_mismatch', 'the two renders have different sizes');
  }
  return {
    width: left.info.width,
    height: left.info.height,
    deltaE: compareRgbBuffers(left.data, right.data, 3, {
      width: left.info.width,
      height: left.info.height,
    }),
  };
}

/**
 * Soft proof compares the sRGB and generic-CMYK page renders from the same
 * source. It is a coarse press-simulation check (not an ICC profile proof):
 * a high ΔE00 means the generic conversion shifts colours noticeably.
 */
export async function softProofPage(
  albumId: string,
  pageId: string,
  dpi = 150,
): Promise<SoftProofReport> {
  const [srgb, cmyk] = await Promise.all([
    renderExportPage(albumId, pageId, dpi, { colorSpace: 'srgb', includeText: false }),
    renderExportPage(albumId, pageId, dpi, { colorSpace: 'cmyk', includeText: false }),
  ]);
  const compared = await compareRenderedImages(srgb.bytes, cmyk.bytes);
  return {
    pageId,
    dpi,
    width: compared.width,
    height: compared.height,
    deltaE: compared.deltaE,
    checkedAt: new Date().toISOString(),
  };
}
