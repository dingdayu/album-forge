import { z } from 'zod';

import { listPhotoAssets } from '@/lib/assets/service';
import { apiRoute } from '@/lib/http/api-route';
import { parseQuery, queryBoolean } from '@/lib/http/query';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const dateQuery = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'invalid date');

const querySchema = z.object({
  q: z.string().trim().max(200).optional(),
  sort: z.enum(['filename', 'capturedAt', 'importedAt', 'fileSize']).default('importedAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  from: dateQuery.optional(),
  to: dateQuery.optional(),
  hasGps: queryBoolean(false).optional(),
  camera: z.string().trim().max(100).optional(),
  source: z.enum(['filesystem', 'upload', 's3', 'external']).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export const GET = apiRoute(async (request) => {
  const query = parseQuery(request, querySchema);
  return listPhotoAssets({
    q: query.q,
    sort: query.sort,
    order: query.order,
    from: query.from,
    to: query.to,
    hasGps: query.hasGps,
    camera: query.camera,
    source: query.source,
    offset: query.offset,
    limit: query.limit,
  });
});
