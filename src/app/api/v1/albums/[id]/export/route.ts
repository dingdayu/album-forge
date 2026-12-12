import { NextResponse } from 'next/server';
import { z } from 'zod';

import { exportAlbumPdf } from '@/lib/export/service';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  dpi: z.number().int().min(72).max(300).optional(),
  pageIds: z.array(z.uuid()).max(100).optional(),
  cropMarks: z.boolean().optional(),
  registrationMarks: z.boolean().optional(),
  colorBars: z.boolean().optional(),
  includeSlug: z.boolean().optional(),
  bleedArtwork: z.boolean().optional(),
  colorSpace: z.enum(['srgb', 'cmyk']).optional(),
});

export const POST = apiRoute<{ id: string }>(async (request, { params }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('request body must be valid JSON');
  }
  const input = bodySchema.parse(body ?? {});
  const result = await exportAlbumPdf(params.id, input);
  return new NextResponse(Buffer.from(result.bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Length': String(result.bytes.byteLength),
      'Content-Disposition': `attachment; filename="${result.filename}"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
      'Cache-Control': 'no-store',
      'X-AlbumForge-Pages': String(result.pages),
      'X-AlbumForge-Dpi': String(result.dpi),
    },
  });
});
