import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getAlbum } from '@/lib/albums/service';
import type { AlbumDetail } from '@/lib/albums/types';
import { readAssetContent } from '@/lib/assets/service';
import { exportAlbumPhotos, renderFramePhoto } from '@/lib/export/photos';
import {
  photoExportFilename,
  resolvePhotoTarget,
  sanitizeExportBaseName,
} from '@/lib/export/photo-types';
import { createZip, crc32 } from '@/lib/export/zip';

describe('individual photo targets', () => {
  it('resolves a portrait 4-inch print at 300 DPI', () => {
    expect(resolvePhotoTarget({ dpi: 300, frameWidthMm: 96.7, frameHeightMm: 99.7 })).toEqual({
      widthMm: 76.2,
      heightMm: 101.6,
      widthPx: 900,
      heightPx: 1200,
      orientation: 'portrait',
    });
  });

  it('uses landscape paper when the frame is wider than it is tall', () => {
    expect(resolvePhotoTarget({ dpi: 300, frameWidthMm: 120, frameHeightMm: 80 })).toMatchObject({
      widthMm: 101.6,
      heightMm: 76.2,
      widthPx: 1200,
      heightPx: 900,
      orientation: 'landscape',
    });
  });

  it('honours an explicit orientation and the 4R size', () => {
    expect(
      resolvePhotoTarget({
        size: '4r',
        orientation: 'portrait',
        dpi: 300,
        frameWidthMm: 120,
        frameHeightMm: 80,
      }),
    ).toMatchObject({
      widthMm: 101.6,
      heightMm: 152.4,
      widthPx: 1200,
      heightPx: 1800,
      orientation: 'portrait',
    });
  });

  it('scales the pixel target with DPI', () => {
    const target = resolvePhotoTarget({ dpi: 150, frameWidthMm: 80, frameHeightMm: 100 });
    expect(target).toMatchObject({ widthPx: 450, heightPx: 600 });
  });

  it('builds stable file names and folder-safe album names', () => {
    expect(photoExportFilename(0, 0)).toBe('p01-f01.jpg');
    expect(photoExportFilename(11, 8)).toBe('p12-f09.jpg');
    expect(sanitizeExportBaseName('Summer in the mountains')).toBe('Summer-in-the-mountains');
    expect(sanitizeExportBaseName('山间夏日')).toBe('album');
  });
});

describe('individual photo rendering', () => {
  it('renders a placed photo at exact 4-inch 300 DPI pixels with print density', async () => {
    const source = await sharp({
      create: {
        width: 1200,
        height: 800,
        channels: 3,
        background: { r: 40, g: 90, b: 160 },
      },
    })
      .jpeg()
      .toBuffer();

    const rendered = await renderFramePhoto({
      bytes: new Uint8Array(source),
      recipe: null,
      widthMm: 96.7,
      heightMm: 99.7,
      dpi: 300,
      quality: 92,
    });

    const metadata = await sharp(Buffer.from(rendered.bytes)).metadata();
    expect(metadata.format).toBe('jpeg');
    expect(metadata.width).toBe(900);
    expect(metadata.height).toBe(1200);
    expect(Math.round(metadata.density ?? 0)).toBe(300);
  });
});

describe('zip writer', () => {
  it('computes the standard CRC32 check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('writes a readable store-only archive', () => {
    const zip = createZip(
      [
        { name: 'p01-f01.jpg', data: new TextEncoder().encode('first') },
        { name: 'p01-f02.jpg', data: new TextEncoder().encode('second') },
      ],
      { modifiedAt: new Date('2026-01-02T03:04:06') },
    );
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const text = Buffer.from(zip).toString('latin1');

    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(zip.length - 12, true)).toBe(2);
    expect(text).toContain('p01-f01.jpg');
    expect(text).toContain('p01-f02.jpg');
    expect(text).toContain('first');
    expect(text).toContain('second');
  });
});

vi.mock('@/lib/albums/service', () => ({ getAlbum: vi.fn() }));
vi.mock('@/lib/assets/service', () => ({ readAssetContent: vi.fn() }));

describe('album photo export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exports one JPEG per placed frame and skips empty frames', async () => {
    const source = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: { r: 120, g: 60, b: 30 },
      },
    })
      .jpeg()
      .toBuffer();

    vi.mocked(readAssetContent).mockResolvedValue({
      bytes: new Uint8Array(source),
      mimeType: 'image/jpeg',
      filename: 'source.jpg',
    });

    const album = {
      id: 'album-1',
      name: 'Test Album',
      status: 'draft',
      orientation: 'portrait',
      pageWidthMm: 330,
      pageHeightMm: 339,
      dpi: 300,
      revision: 1,
      pageCount: 2,
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      description: null,
      bleedMm: 3,
      safeMarginMm: 5,
      background: null,
      settings: { spineMm: 55 },
      pages: [
        {
          id: 'page-1',
          projectId: 'album-1',
          position: 0,
          name: null,
          templateSlug: 'album-33-nine-grid',
          pageWidthMm: 330,
          pageHeightMm: 339,
          background: null,
          frames: [
            {
              id: 'frame-1',
              pageId: 'page-1',
              position: 0,
              assetId: 'asset-a',
              x: 0,
              y: 0,
              width: 0.3,
              height: 0.3,
            },
            {
              id: 'frame-2',
              pageId: 'page-1',
              position: 1,
              assetId: null,
              x: 0.4,
              y: 0,
              width: 0.3,
              height: 0.3,
            },
          ],
          texts: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'page-2',
          projectId: 'album-1',
          position: 1,
          name: null,
          templateSlug: null,
          pageWidthMm: 330,
          pageHeightMm: 339,
          background: null,
          frames: [
            {
              id: 'frame-3',
              pageId: 'page-2',
              position: 0,
              assetId: 'asset-b',
              x: 0,
              y: 0,
              width: 0.3,
              height: 0.3,
            },
          ],
          texts: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    } as unknown as AlbumDetail;
    vi.mocked(getAlbum).mockResolvedValue(album);

    const result = await exportAlbumPhotos('album-1', { dpi: 300, quality: 80 });
    const archive = Buffer.from(result.bytes).toString('latin1');

    expect(result).toMatchObject({
      photos: 2,
      pages: 2,
      size: '4cun',
      dpi: 300,
      filename: 'Test-Album-4cun-300dpi.zip',
    });
    expect(archive).toContain('p01-f01.jpg');
    expect(archive).toContain('p02-f01.jpg');
    expect(archive).not.toContain('p01-f02.jpg');
    expect(vi.mocked(readAssetContent)).toHaveBeenCalledTimes(2);
  });

  it('rejects an album with no placed photographs', async () => {
    vi.mocked(getAlbum).mockResolvedValue({
      id: 'album-1',
      name: 'Empty',
      pages: [
        {
          id: 'page-1',
          position: 0,
          pageWidthMm: 330,
          pageHeightMm: 339,
          frames: [],
        },
      ],
    } as unknown as AlbumDetail);

    await expect(exportAlbumPhotos('album-1')).rejects.toMatchObject({ code: 'no_photos' });
  });
});
