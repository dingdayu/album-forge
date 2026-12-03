import { getTemplateDetail } from '@/lib/albums/service';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ slug: string }>(async (_request, { params }) => {
  const template = getTemplateDetail(params.slug);
  return { template };
});
