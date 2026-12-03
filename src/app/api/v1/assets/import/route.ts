import { z } from 'zod';

import { importPhotoFromRoot } from '@/lib/assets/service';
import { importVideoFromRoot, isVideoFilename } from '@/lib/video/service';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  root: z.string().min(1).max(64),
  path: z.string().min(1).max(4096),
  allowDuplicate: z.boolean().optional().default(false),
});

export const POST = apiRoute(async (request) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('expected a JSON body');
  }
  const input = bodySchema.parse(body);
  if (isVideoFilename(input.path)) {
    return importVideoFromRoot(input.root, input.path, input.allowDuplicate);
  }
  const result = await importPhotoFromRoot(input.root, input.path, input.allowDuplicate);
  return result;
});
