import { NextResponse } from 'next/server';

import { createAlbum, listAlbums } from '@/lib/albums/service';
import { albumCreateSchema, albumListQuerySchema } from '@/lib/albums/schemas';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';
import { parseQuery } from '@/lib/http/query';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request) => {
  const query = parseQuery(request, albumListQuerySchema);
  return listAlbums(query);
});

export const POST = apiRoute(async (request) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('expected a JSON body');
  }
  const input = albumCreateSchema.parse(body);
  const album = await createAlbum(input);
  return NextResponse.json({ album }, { status: 201 });
});
