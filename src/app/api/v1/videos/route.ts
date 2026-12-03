import { z } from 'zod';

import { listVideos } from '@/lib/video/service';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const GET = apiRoute(async (request) => {
  const url = request.nextUrl;
  const parsed = querySchema.parse({
    limit: url.searchParams.get('limit') ?? undefined,
    offset: url.searchParams.get('offset') ?? undefined,
  });
  return listVideos(parsed.limit, parsed.offset);
});
