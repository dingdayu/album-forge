import { NextResponse } from 'next/server';

import { albumUpdateSchema } from '@/lib/albums/schemas';
import { deleteAlbum, getAlbum, updateAlbum } from '@/lib/albums/service';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ id: string }>(async (_request, { params }) => {
  const album = await getAlbum(params.id);
  return { album };
});

export const PATCH = apiRoute<{ id: string }>(async (request, { params }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('expected a JSON body');
  }
  const input = albumUpdateSchema.parse(body);
  const album = await updateAlbum(params.id, input);
  return { album };
});

export const DELETE = apiRoute<{ id: string }>(async (_request, { params }) => {
  await deleteAlbum(params.id);
  return new NextResponse(null, { status: 204 });
});
