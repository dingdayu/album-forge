import { NextResponse } from 'next/server';

import { readAssetContent } from '@/lib/assets/service';
import { bytesToResponseBody } from '@/lib/http/body';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ id: string }>(async (_request, { params }) => {
  const content = await readAssetContent(params.id, 'thumbnail');
  return new NextResponse(bytesToResponseBody(content.bytes), {
    headers: {
      'Content-Type': 'image/webp',
      'Content-Length': String(content.bytes.byteLength),
      'Cache-Control': 'private, max-age=86400',
    },
  });
});
