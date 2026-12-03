import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

import type { AlbumDetail, AlbumPageDetail } from '@/lib/albums/types';
import { buildAlbumPdf } from '@/lib/export/pdf';
import { renderAlbumPage } from '@/lib/export/page-render';

async function syntheticJpeg(width = 400, height = 300): Promise<Uint8Array> {
  return sharp({
    create: { width, height, channels: 3, background: '#336699' },
  })
    .jpeg()
    .toBuffer();
}

const album = {
  id: 'album-1',
  name: 'Export Test',
  status: 'draft',
  orientation: 'portrait',
  pageWidthMm: 100,
  pageHeightMm: 100,
  dpi: 300,
  revision: 1,
  pageCount: 1,
  updatedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  description: null,
  bleedMm: 2,
  safeMarginMm: 4,
  background: null,
  settings: null,
  pages: [],
} as unknown as AlbumDetail;

const page = {
  id: 'page-1',
  projectId: 'album-1',
  position: 0,
  name: null,
  templateSlug: null,
  pageWidthMm: 100,
  pageHeightMm: 100,
  background: null,
  frames: [
    {
      id: 'frame-1',
      pageId: 'page-1',
      position: 0,
      assetId: 'asset-1',
      x: 0.1,
      y: 0.1,
      width: 0.5,
      height: 0.5,
      photoWidthMm: 50,
      photoHeightMm: 50,
      paddingMm: 0,
      border: null,
      background: null,
      recipe: null,
      zIndex: 0,
      locked: false,
    },
  ],
  texts: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
} as unknown as AlbumPageDetail;

describe('print page renderer', () => {
  it('renders the media box at the requested DPI', async () => {
    const bytes = await syntheticJpeg();
    const render = await renderAlbumPage({
      album,
      page,
      dpi: 72,
      assetBytes: new Map([['asset-1', bytes]]),
    });
    const metadata = await sharp(render.bytes).metadata();
    expect(render.width).toBe(Math.round((104 / 25.4) * 72));
    expect(render.height).toBe(Math.round((104 / 25.4) * 72));
    expect(metadata.format).toBe('jpeg');
    expect(metadata.density).toBe(72);
  });
});

describe('PDF assembly', () => {
  it('creates one PDF page with the media size', async () => {
    const bytes = await syntheticJpeg();
    const render = await renderAlbumPage({
      album,
      page,
      dpi: 72,
      assetBytes: new Map([['asset-1', bytes]]),
    });
    const pdfBytes = await buildAlbumPdf(album, [{ page, render }]);
    const pdf = await PDFDocument.load(pdfBytes);
    expect(pdf.getPageCount()).toBe(1);
    const pdfPage = pdf.getPage(0);
    expect(pdfPage.getWidth()).toBeCloseTo((104 / 25.4) * 72, 1);
    expect(pdfPage.getHeight()).toBeCloseTo((104 / 25.4) * 72, 1);
  });
});
