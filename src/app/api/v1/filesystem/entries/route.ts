import { z } from 'zod';

import type { DirectoryListing } from '@/lib/api-types';
import { getFilesystemBrowser } from '@/lib/fs';
import { apiRoute } from '@/lib/http/api-route';
import { parseQuery, queryBoolean } from '@/lib/http/query';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const querySchema = z.object({
  root: z.string().min(1),
  path: z.string().default(''),
  imagesOnly: queryBoolean(false),
  includeDirectories: queryBoolean(true),
  sort: z.enum(['name', 'size', 'modified']).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const GET = apiRoute(async (request) => {
  const query = parseQuery(request, querySchema);
  const result: DirectoryListing = await getFilesystemBrowser().browse(query.root, query.path, {
    imagesOnly: query.imagesOnly,
    includeDirectories: query.includeDirectories,
    sort: query.sort,
    order: query.order,
    offset: query.offset,
    limit: query.limit,
  });
  return result;
});
