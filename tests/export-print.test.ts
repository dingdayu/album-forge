import { PDFDocument, PDFName } from 'pdf-lib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import type { AlbumDetail, AlbumPageDetail } from '@/lib/albums/types';
import {
  buildColorBarsSvg,
  buildCropMarksSvg,
  buildRegistrationMarksSvg,
  buildSlugSvg,
  renderAlbumPage,
} from '@/lib/export/page-render';
import { buildAlbumPdf } from '@/lib/export/pdf';
import { srgbIccProfile } from '@/lib/export/color';

const DPI = 72;
const POINTS_PER_MM = 72 / 25.4;
const PAGE_MM = 100;
const BLEED_MM = 3;

const album = {
  id: 'album-1',
  name: 'Print Test',
  status: 'draft',
  orientation: 'portrait',
  pageWidthMm: PAGE_MM,
  pageHeightMm: PAGE_MM,
  dpi: 300,
  revision: 1,
  pageCount: 1,
  updatedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  description: null,
  bleedMm: BLEED_MM,
  safeMarginMm: 4,
  background: null,
  settings: null,
  pages: [],
} as unknown as AlbumDetail;

function page(): AlbumPageDetail {
  return {
    id: 'page-1',
    projectId: 'album-1',
    position: 0,
    name: null,
    templateSlug: null,
    pageWidthMm: PAGE_MM,
    pageHeightMm: PAGE_MM,
    background: null,
    frames: [
      {
        id: 'frame-1',
        pageId: 'page-1',
        position: 0,
        assetId: 'asset-1',
        x: 0,
        y: 0,
        width: 1,
        height: 1,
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
}

async function solidAsset(): Promise<Buffer> {
  return sharp({
    create: { width: 80, height: 80, channels: 3, background: '#336699' },
  })
    .jpeg()
    .toBuffer();
}

describe('crop marks', () => {
  it('draws eight marks inside the bleed area', () => {
    const svg = buildCropMarksSvg(300, 300, 12, 3);
    expect(svg.match(/<line /g)).toHaveLength(8);
    expect(svg).toContain('stroke="#000000"');
  });

  it('skips marks when the bleed is too narrow', () => {
    expect(buildCropMarksSvg(300, 300, 2, 3)).toBe('');
  });
});

describe('bleed artwork and crop marks', () => {
  it('keeps media dimensions and changes output when marks are drawn', async () => {
    const assetBytes = new Map([['asset-1', await solidAsset()]]);
    const plain = await renderAlbumPage({
      album,
      page: page(),
      dpi: DPI,
      assetBytes,
      cropMarks: false,
      bleedArtwork: true,
    });
    const marked = await renderAlbumPage({
      album,
      page: page(),
      dpi: DPI,
      assetBytes,
      cropMarks: true,
      bleedArtwork: true,
    });

    expect(marked.width).toBe(plain.width);
    expect(marked.height).toBe(plain.height);
    expect(Buffer.from(marked.bytes).equals(Buffer.from(plain.bytes))).toBe(false);
  });

  it('extends edge artwork into the bleed instead of leaving it blank', async () => {
    const assetBytes = new Map([['asset-1', await solidAsset()]]);
    const extended = await renderAlbumPage({
      album,
      page: page(),
      dpi: DPI,
      assetBytes,
      cropMarks: false,
      bleedArtwork: true,
    });
    const blank = await renderAlbumPage({
      album,
      page: page(),
      dpi: DPI,
      assetBytes,
      cropMarks: false,
      bleedArtwork: false,
    });

    const extendedPixel = await sharp(extended.bytes)
      .extract({ left: 1, top: 1, width: 1, height: 1 })
      .raw()
      .toBuffer();
    const blankPixel = await sharp(blank.bytes)
      .extract({ left: 1, top: 1, width: 1, height: 1 })
      .raw()
      .toBuffer();
    expect(extendedPixel.equals(blankPixel)).toBe(false);
  });
});

describe('PDF colour metadata', () => {
  it('exposes a valid sRGB ICC profile', async () => {
    const profile = await srgbIccProfile();
    expect(profile.length).toBeGreaterThan(100);
    expect(profile.subarray(36, 40).toString('ascii')).toBe('acsp');
  });

  it('adds an sRGB OutputIntent to the PDF catalog', async () => {
    const assetBytes = new Map([['asset-1', await solidAsset()]]);
    const render = await renderAlbumPage({
      album,
      page: page(),
      dpi: DPI,
      assetBytes,
      cropMarks: false,
      bleedArtwork: true,
    });
    const bytes = await buildAlbumPdf(album, [{ page: page(), render }]);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.catalog.get(PDFName.of('OutputIntents'))).toBeDefined();
  });
});

describe('PDF print boxes', () => {
  it('sets MediaBox, BleedBox and TrimBox for the bleed sheet', async () => {
    const assetBytes = new Map([['asset-1', await solidAsset()]]);
    const render = await renderAlbumPage({
      album,
      page: page(),
      dpi: DPI,
      assetBytes,
      cropMarks: false,
      bleedArtwork: true,
    });
    const bytes = await buildAlbumPdf(album, [{ page: page(), render }]);
    const pdf = await PDFDocument.load(bytes);
    const [pdfPage] = pdf.getPages();
    const media = pdfPage!.getMediaBox();
    const bleed = pdfPage!.getBleedBox();
    const trim = pdfPage!.getTrimBox();

    expect(media.width).toBeCloseTo((PAGE_MM + BLEED_MM * 2) * POINTS_PER_MM, 1);
    expect(bleed.width).toBeCloseTo(media.width, 1);
    expect(trim.width).toBeCloseTo(PAGE_MM * POINTS_PER_MM, 1);
    expect(trim.x).toBeCloseTo(BLEED_MM * POINTS_PER_MM, 1);
  });
});

describe('CMYK and vector text output', () => {
  it('renders a CMYK page JPEG with a CMYK ICC profile', async () => {
    const assetBytes = new Map([['asset-1', await solidAsset()]]);
    const render = await renderAlbumPage({
      album,
      page: page(),
      dpi: DPI,
      assetBytes,
      colorSpace: 'cmyk',
      cropMarks: false,
      bleedArtwork: true,
      includeText: false,
    });
    const metadata = await sharp(render.bytes).metadata();
    expect(metadata.space).toBe('cmyk');
    expect(metadata.channels).toBe(4);
    expect(metadata.hasProfile).toBe(true);
  });

  it('draws text as PDF fonts rather than a raster overlay', async () => {
    const textPage = page();
    textPage.texts = [
      {
        id: 'text-1',
        pageId: 'page-1',
        frameId: null,
        kind: 'caption',
        content: 'Vector caption',
        positionX: 0.1,
        positionY: 0.1,
        width: 0.8,
        height: 0.05,
        alignment: 'center',
        typography: {
          fontSizeMm: 5,
          color: '#3f2f22',
          fontFamily: 'Ma Shan Zheng',
          lineHeight: 1.2,
        },
      },
    ];
    const assetBytes = new Map([['asset-1', await solidAsset()]]);
    const render = await renderAlbumPage({
      album,
      page: textPage,
      dpi: DPI,
      assetBytes,
      colorSpace: 'cmyk',
      cropMarks: false,
      bleedArtwork: true,
      includeText: false,
    });
    const bytes = await buildAlbumPdf(album, [{ page: textPage, render }], {
      colorSpace: 'cmyk',
      drawText: true,
    });
    const pdf = await PDFDocument.load(bytes);
    const pdfPage = pdf.getPages()[0]!;
    expect(pdfPage.node.Resources()?.lookup(PDFName.of('Font'))).toBeDefined();
    expect(pdf.catalog.get(PDFName.of('Metadata'))).toBeDefined();
  });
});

describe('registration, colour bars and slug', () => {
  it('renders corner targets, colour patches and a slug when bleed allows', () => {
    const pxPerMm = 10;
    const bleedPx = 40;
    const registration = buildRegistrationMarksSvg(400, 500, bleedPx, pxPerMm);
    expect(registration).toContain('<circle');
    expect(registration.match(/<circle/g)).toHaveLength(4);

    const bars = buildColorBarsSvg(400, 500, bleedPx, pxPerMm);
    expect(bars.match(/<rect/g)).toHaveLength(8);

    const slug = buildSlugSvg(400, 500, bleedPx, pxPerMm, 'Summer · 300 DPI');
    expect(slug).toContain('Summer');
    expect(slug).toContain('300 DPI');
  });

  it('skips marks when the bleed is too narrow', () => {
    expect(buildRegistrationMarksSvg(400, 500, 5, 10)).toBe('');
    expect(buildColorBarsSvg(400, 500, 5, 10)).toBe('');
    expect(buildSlugSvg(400, 500, 5, 10, 'slug')).toBe('');
  });
});
