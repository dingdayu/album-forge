import { templateListQuerySchema } from '@/lib/albums/schemas';
import { listTemplates } from '@/lib/albums/service';
import { apiRoute } from '@/lib/http/api-route';
import { parseQuery } from '@/lib/http/query';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request) => {
  const query = parseQuery(request, templateListQuerySchema);
  return listTemplates(query);
});
