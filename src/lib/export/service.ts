import 'server-only';

import { getAlbum } from '@/lib/albums/service';
import { validateAlbumForExport } from '@/lib/albums/validation';
import { readAssetContent } from '@/lib/assets/service';
import { AppError } from '@/lib/errors';
import { buildAlbumPdf } from './pdf';
import { renderAlbumPage, type RenderPageOptions } from './page-render';
import type { ExportPageRender } from './types';

const MAX_PDF_PAGES = 100;

function assetIdsForPages(pages: readonly { frames: { assetId?: string | null }[] }[]): string[] {
  return [
    ...new Set(
      pages.flatMap((page) =>
        page.frames
          .map((frame) => frame.assetId)
          .filter((value): value is string => Boolean(value)),
      ),
    ),
  ];
}

async function loadAssetBytes(ids: readonly string[]): Promise<Map<string, Uint8Array>> {
  const map = new Map<string, Uint8Array>();
  await Promise.all(
    ids.map(async (id) => {
      const content = await readAssetContent(id, 'original');
      map.set(id, content.bytes);
    }),
  );
  return map;
}

export async function renderExportPage(
  albumId: string,
  pageId: string,
  dpi: number,
  options: RenderPageOptions = {},
): Promise<ExportPageRender> {
  const album = await getAlbum(albumId);
  const page = album.pages.find((candidate) => candidate.id === pageId);
  if (!page) {
    throw new AppError(404, 'page_not_found', 'album page not found', { pageId });
  }
  const bytes = await loadAssetBytes(assetIdsForPages([page]));
  return renderAlbumPage({ album, page, dpi, assetBytes: bytes, ...options });
}

export interface AlbumPdfResult {
  bytes: Uint8Array;
  filename: string;
  pages: number;
  dpi: number;
}

export interface ExportAlbumPdfOptions extends RenderPageOptions {
  dpi?: number;
  /** Derive a slug line from the album name and DPI. */
  includeSlug?: boolean;
  pageIds?: readonly string[];
  /** Receives 0..100 while the export runs. */
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

function assertNotAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new AppError(499, 'export_cancelled', 'export cancelled');
  }
}

export async function exportAlbumPdf(
  albumId: string,
  options: ExportAlbumPdfOptions = {},
): Promise<AlbumPdfResult> {
  const dpi = Math.round(options.dpi ?? 300);
  if (!Number.isFinite(dpi) || dpi < 72 || dpi > 300) {
    throw new AppError(400, 'invalid_dpi', 'PDF export dpi must be between 72 and 300');
  }
  const onProgress = options.onProgress;
  onProgress?.(2);
  assertNotAborted(options.signal);

  const validation = await validateAlbumForExport(albumId);
  assertNotAborted(options.signal);
  onProgress?.(8);
  if (validation.summary.errors > 0) {
    throw new AppError(422, 'export_validation_failed', 'the album has blocking export errors', {
      summary: validation.summary,
      pages: validation.pages
        .filter((page) => page.issues.some((issue) => issue.severity === 'error'))
        .map((page) => ({
          pageId: page.pageId,
          position: page.position,
          issues: page.issues.filter((issue) => issue.severity === 'error'),
        })),
    });
  }

  const album = await getAlbum(albumId);
  // The background-job contract uses [] for "all pages"; never interpret an
  // empty selection as "export nothing".
  const selected =
    options.pageIds && options.pageIds.length > 0
      ? album.pages.filter((page) => options.pageIds?.includes(page.id))
      : album.pages;
  if (selected.length === 0) {
    throw new AppError(422, 'no_pages', 'the album has no pages to export');
  }
  if (selected.length > MAX_PDF_PAGES) {
    throw new AppError(422, 'too_many_pages', 'the export exceeds the page limit', {
      pages: selected.length,
      maxPages: MAX_PDF_PAGES,
    });
  }

  const bytesById = await loadAssetBytes(assetIdsForPages(selected));
  assertNotAborted(options.signal);
  onProgress?.(12);
  const rendered = [];
  for (const [index, page] of selected.entries()) {
    assertNotAborted(options.signal);
    rendered.push({
      page,
      render: await renderAlbumPage({
        album,
        page,
        dpi,
        assetBytes: bytesById,
        cropMarks: options.cropMarks ?? true,
        registrationMarks: options.registrationMarks ?? false,
        colorBars: options.colorBars ?? false,
        slug: options.includeSlug ? `${album.name} · ${dpi} DPI` : null,
        bleedArtwork: options.bleedArtwork ?? true,
        colorSpace: options.colorSpace ?? 'srgb',
        includeText: false,
      }),
    });
    onProgress?.(12 + Math.round(((index + 1) / selected.length) * 78));
  }
  assertNotAborted(options.signal);
  onProgress?.(94);
  const bytes = await buildAlbumPdf(album, rendered, {
    colorSpace: options.colorSpace ?? 'srgb',
    drawText: true,
  });
  onProgress?.(100);
  const safeName = album.name.replaceAll(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'album';
  return { bytes, filename: `${safeName}-${dpi}dpi.pdf`, pages: selected.length, dpi };
}
