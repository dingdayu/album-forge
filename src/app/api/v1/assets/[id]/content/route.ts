import { NextResponse } from 'next/server';

import { readAssetContent } from '@/lib/assets/service';
import { bytesToResponseBody } from '@/lib/http/body';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function contentDisposition(filename: string): string {
  const ascii = filename
    .replaceAll(/[^\x20-\x7e]/g, '_')
    .replaceAll('"', '_')
    .replaceAll('\\', '_')
    .replaceAll(/[\r\n]/g, '');
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export const GET = apiRoute<{ id: string }>(async (_request, { params }) => {
  const content = await readAssetContent(params.id, 'original');
  return new NextResponse(bytesToResponseBody(content.bytes), {
    headers: {
      'Content-Type': content.mimeType,
      'Content-Length': String(content.bytes.byteLength),
      'Content-Disposition': contentDisposition(content.filename),
      'Cache-Control': 'private, max-age=3600',
    },
  });
});
