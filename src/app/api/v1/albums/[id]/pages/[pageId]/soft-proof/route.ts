import { z } from 'zod';

import { BadRequestError } from '@/lib/errors';
import { softProofPage } from '@/lib/export/soft-proof';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  dpi: z.number().int().min(72).max(300).optional(),
});

export const POST = apiRoute<{ id: string; pageId: string }>(async (request, { params }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('request body must be valid JSON');
  }
  const input = bodySchema.parse(body ?? {});
  return softProofPage(params.id, params.pageId, input.dpi ?? 150);
});
