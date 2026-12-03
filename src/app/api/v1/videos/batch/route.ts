import { z } from 'zod';

import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';
import { listVideoBatches, startVideoBatch } from '@/lib/video/batch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  videoIds: z.array(z.string().min(1).max(128)).max(500).optional(),
  rootId: z.string().min(1).max(64).optional(),
  path: z.string().max(4096).optional(),
  recursive: z.boolean().optional().default(false),
});

export const GET = apiRoute(async () => {
  return { items: listVideoBatches() };
});

export const POST = apiRoute(async (request) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('expected a JSON body');
  }
  const input = bodySchema.parse(body);
  return startVideoBatch(input);
});
