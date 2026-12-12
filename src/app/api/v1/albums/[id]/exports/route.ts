import { NextResponse } from 'next/server';
import { z } from 'zod';

import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';
import { createExportJob, listAlbumExportJobs } from '@/lib/export/jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z
  .object({
    format: z.enum(['pdf', 'images']).optional(),
    dpi: z.number().int().min(72).max(600).optional(),
    pageIds: z.array(z.uuid()).max(100).optional(),
    cropMarks: z.boolean().optional(),
    registrationMarks: z.boolean().optional(),
    colorBars: z.boolean().optional(),
    includeSlug: z.boolean().optional(),
    bleedArtwork: z.boolean().optional(),
    colorSpace: z.enum(['srgb', 'cmyk']).optional(),
    size: z.enum(['4cun', '4r']).optional(),
    orientation: z.enum(['auto', 'portrait', 'landscape']).optional(),
  })
  .strict();

export const POST = apiRoute<{ id: string }>(async (request, { params }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('request body must be valid JSON');
  }

  const input = bodySchema.parse(body ?? {});
  const job = await createExportJob(params.id, input);
  return NextResponse.json({ job }, { status: 202, headers: { 'Cache-Control': 'no-store' } });
});

export const GET = apiRoute<{ id: string }>(async (_request, { params }) => {
  const items = await listAlbumExportJobs(params.id);
  return { items };
});
