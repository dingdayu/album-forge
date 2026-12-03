import { NextResponse } from 'next/server';

import { renderExportPage } from '@/lib/export/service';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ id: string; pageId: string }>(async (request, { params }) => {
  const raw = request.nextUrl.searchParams.get('dpi') ?? '300';
  const dpi = Number(raw);
  if (!Number.isInteger(dpi) || dpi < 72 || dpi > 600) {
    throw new BadRequestError('dpi must be an integer between 72 and 600');
  }
  const render = await renderExportPage(params.id, params.pageId, dpi);
  return new NextResponse(Buffer.from(render.bytes), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(render.bytes.byteLength),
      'Cache-Control': 'no-store',
      'Content-Disposition': `inline; filename="page-${params.pageId}-${dpi}dpi.jpg"`,
      'X-AlbumForge-Width': String(render.width),
      'X-AlbumForge-Height': String(render.height),
      'X-AlbumForge-Dpi': String(render.dpi),
    },
  });
});
