import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import type { AlbumDetail, AlbumPageDetail } from '@/lib/albums/types';
import { buildTextOverlaySvg, renderAlbumPage } from '@/lib/export/page-render';

const DPI = 72;
const MM_PER_INCH = 25.4;
const BLEED_MM = 2;
const PAGE_MM = 100;

const album = {
  id: 'album-1',
  name: 'Text Render Test',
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

function makePage(texts: AlbumPageDetail['texts'] = []): AlbumPageDetail {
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
        photoWidthMm: PAGE_MM,
        photoHeightMm: PAGE_MM,
        paddingMm: 0,
        border: null,
        background: null,
        recipe: null,
        zIndex: 0,
        locked: false,
      },
    ],
    texts,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as unknown as AlbumPageDetail;
}

function caption(overrides: Partial<AlbumPageDetail['texts'][number]> = {}) {
  return {
    id: 'text-1',
    pageId: 'page-1',
    frameId: null,
    kind: 'caption',
    content: 'Caption',
    positionX: 0.1,
    positionY: 0.1,
    width: 0.8,
    height: 0.05,
    alignment: 'left',
    typography: null,
    ...overrides,
  } as AlbumPageDetail['texts'][number];
}

const pxPerMm = DPI / MM_PER_INCH;

function numberAttribute(svg: string, attribute: string): number {
  const match = new RegExp(`${attribute}="([\\d.]+)"`).exec(svg);
  expect(match, `missing ${attribute}`).not.toBeNull();
  return Number(match![1]);
}

describe('text overlay SVG', () => {
  it('covers the full media box and positions text with bleed', () => {
    const page = makePage([
      caption({ positionX: 0.25, positionY: 0.5, width: 0.5, alignment: 'center' }),
    ]);
    const svg = buildTextOverlaySvg(page, album, DPI);

    expect(numberAttribute(svg, 'width')).toBe(Math.round((PAGE_MM + BLEED_MM * 2) * pxPerMm));
    expect(numberAttribute(svg, 'height')).toBe(Math.round((PAGE_MM + BLEED_MM * 2) * pxPerMm));

    const x = numberAttribute(svg, 'x');
    const y = numberAttribute(svg, 'y');
    expect(x).toBeCloseTo((BLEED_MM + 0.25 * PAGE_MM + (0.5 * PAGE_MM) / 2) * pxPerMm, 2);
    expect(y).toBeCloseTo((BLEED_MM + 0.5 * PAGE_MM) * pxPerMm, 2);
    expect(numberAttribute(svg, 'font-size')).toBeCloseTo(3.2 * pxPerMm, 2);
  });

  it('supports left, center and right alignment', () => {
    const boxX = (BLEED_MM + 0.1 * PAGE_MM) * pxPerMm;
    const boxWidth = 0.8 * PAGE_MM * pxPerMm;
    const expected = {
      left: boxX,
      center: boxX + boxWidth / 2,
      right: boxX + boxWidth,
    } as const;

    for (const alignment of ['left', 'center', 'right'] as const) {
      const svg = buildTextOverlaySvg(makePage([caption({ alignment })]), album, DPI);
      expect(svg).toContain(
        `text-anchor="${alignment === 'left' ? 'start' : alignment === 'right' ? 'end' : 'middle'}"`,
      );
      expect(numberAttribute(svg, 'x')).toBeCloseTo(expected[alignment], 2);
    }
  });

  it('escapes XML content and renders one tspan per line', () => {
    const svg = buildTextOverlaySvg(
      makePage([caption({ content: '<Tom & "Jerry">\nsecond line' })]),
      album,
      DPI,
    );

    expect(svg).toContain('&lt;Tom &amp; &quot;Jerry&quot;&gt;');
    expect(svg).not.toContain('<Tom');
    expect(svg.match(/<tspan /g)).toHaveLength(2);
    const dys = [...svg.matchAll(/dy="([\d.]+)"/g)].map((match) => Number(match[1]));
    expect(dys).toHaveLength(2);
    expect(dys[0]).toBe(0);
    expect(dys[1]).toBeCloseTo(3.2 * 1.2 * pxPerMm, 2);
  });
});

describe('print page renderer text', () => {
  it('renders text above the photos and changes the output', async () => {
    const solid = await sharp({
      create: { width: 80, height: 80, channels: 3, background: '#336699' },
    })
      .jpeg()
      .toBuffer();
    const assetBytes = new Map([['asset-1', solid]]);

    const withoutText = await renderAlbumPage({
      album,
      page: makePage([]),
      dpi: DPI,
      assetBytes,
    });
    const withText = await renderAlbumPage({
      album,
      page: makePage([
        caption({
          content: 'HELLO',
          positionX: 0.2,
          positionY: 0.45,
          width: 0.6,
          alignment: 'center',
          typography: {
            fontSizeMm: 6,
            color: '#000000',
            fontFamily: 'sans-serif',
            lineHeight: 1.2,
          },
        }),
      ]),
      dpi: DPI,
      assetBytes,
    });

    expect(withText.width).toBe(withoutText.width);
    expect(withText.height).toBe(withoutText.height);
    expect(Buffer.from(withText.bytes).equals(Buffer.from(withoutText.bytes))).toBe(false);
  });
});
