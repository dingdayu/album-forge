import { NextResponse } from 'next/server';

import { pageUpdateSchema } from '@/lib/albums/schemas';
import { deleteAlbumPage, updateAlbumPage } from '@/lib/albums/service';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = apiRoute<{ id: string; pageId: string }>(async (request, { params }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('expected a JSON body');
  }
  const input = pageUpdateSchema.parse(body);
  return updateAlbumPage(params.id, params.pageId, input);
});

export const DELETE = apiRoute<{ id: string; pageId: string }>(async (_request, { params }) => {
  await deleteAlbumPage(params.id, params.pageId);
  return new NextResponse(null, { status: 204 });
});
