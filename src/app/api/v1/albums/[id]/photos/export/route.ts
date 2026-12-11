import { NextResponse } from 'next/server';
import { z } from 'zod';

import { exportAlbumPhotos } from '@/lib/export/photos';
import { PHOTO_EXPORT_SIZES_KEYS, type PhotoExportSize } from '@/lib/export/photo-types';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  size: z.enum(PHOTO_EXPORT_SIZES_KEYS as [PhotoExportSize, ...PhotoExportSize[]]).optional(),
  orientation: z.enum(['auto', 'portrait', 'landscape']).optional(),
  dpi: z.number().int().min(72).max(600).optional(),
  quality: z.number().int().min(1).max(100).optional(),
  pageIds: z.array(z.uuid()).max(100).optional(),
});

export const POST = apiRoute<{ id: string }>(async (request, { params }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('request body must be valid JSON');
  }
  const input = bodySchema.parse(body ?? {});
  const result = await exportAlbumPhotos(params.id, input);
  return new NextResponse(Buffer.from(result.bytes), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Length': String(result.bytes.byteLength),
      'Content-Disposition': `attachment; filename="${result.filename}"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
      'Cache-Control': 'no-store',
      'X-AlbumForge-Photos': String(result.photos),
      'X-AlbumForge-Pages': String(result.pages),
      'X-AlbumForge-Photo-Size': result.size,
      'X-AlbumForge-Dpi': String(result.dpi),
    },
  });
});
