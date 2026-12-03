import { z } from 'zod';

import { importVideoFrames } from '@/lib/video/service';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  timestampsMs: z.array(z.number().int().min(0)).min(1).max(20),
});

export const POST = apiRoute<{ id: string }>(async (request, { params }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('request body must be valid JSON');
  }
  const input = bodySchema.parse(body ?? {});
  return importVideoFrames(params.id, input.timestampsMs);
});
