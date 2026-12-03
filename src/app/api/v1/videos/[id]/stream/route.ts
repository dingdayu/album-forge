import { Readable } from 'node:stream';

import { NextResponse } from 'next/server';

import { apiRoute } from '@/lib/http/api-route';
import { streamVideo } from '@/lib/video/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function responseBody(stream: Readable): ReadableStream<Uint8Array> {
  return Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>;
}

export const GET = apiRoute<{ id: string }>(async (request, { params }) => {
  const range = request.headers.get('range');
  if (!range) {
    const video = await streamVideo(params.id);
    return new NextResponse(responseBody(video.stream), {
      status: 200,
      headers: {
        'Content-Type': video.mimeType,
        'Content-Length': String(video.sizeBytes),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) {
    const video = await streamVideo(params.id);
    return new NextResponse(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${video.sizeBytes}` },
    });
  }
  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Number(match[2]) : undefined;
  const video = await streamVideo(params.id);
  const size = video.sizeBytes;
  const resolvedEnd = end ?? size - 1;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(resolvedEnd) ||
    start < 0 ||
    start >= size ||
    resolvedEnd >= size ||
    start > resolvedEnd
  ) {
    return new NextResponse(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${size}` },
    });
  }

  const ranged = await streamVideo(params.id, { start, end: resolvedEnd });
  return new NextResponse(responseBody(ranged.stream), {
    status: 206,
    headers: {
      'Content-Type': ranged.mimeType,
      'Content-Length': String(resolvedEnd - start + 1),
      'Content-Range': `bytes ${start}-${resolvedEnd}/${size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=3600',
    },
  });
});
