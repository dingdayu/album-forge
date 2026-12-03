import { NextResponse } from 'next/server';

import { readVideoCandidate } from '@/lib/video/service';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ id: string; candidateId: string }>(async (_request, { params }) => {
  const bytes = await readVideoCandidate(params.id, params.candidateId);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, max-age=86400',
    },
  });
});
