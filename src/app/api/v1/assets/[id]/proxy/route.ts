import { NextResponse } from 'next/server';

import { ensureEditProxy } from '@/lib/edit/proxy';
import { apiRoute } from '@/lib/http/api-route';
import { bytesToResponseBody } from '@/lib/http/body';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/assets/[id]/proxy
 *
 * Returns the lazily generated 2560 px sRGB WebP edit proxy. Storage keys stay
 * server-side; the bytes are streamed straight from the stored object.
 */
export const GET = apiRoute<{ id: string }>(async (_request, { params }) => {
  const proxy = await ensureEditProxy(params.id);
  return new NextResponse(bytesToResponseBody(proxy.bytes), {
    headers: {
      'Content-Type': proxy.mimeType,
      'Content-Length': String(proxy.bytes.byteLength),
      'Cache-Control': 'private, max-age=86400',
    },
  });
});
