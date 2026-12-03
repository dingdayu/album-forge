import { NextResponse } from 'next/server';

import { pageCreateSchema } from '@/lib/albums/schemas';
import { createAlbumPage, listAlbumPages } from '@/lib/albums/service';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ id: string }>(async (_request, { params }) => {
  return listAlbumPages(params.id);
});

export const POST = apiRoute<{ id: string }>(async (request, { params }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('expected a JSON body');
  }
  const input = pageCreateSchema.parse(body);
  const page = await createAlbumPage(params.id, input);
  return NextResponse.json({ page }, { status: 201 });
});
