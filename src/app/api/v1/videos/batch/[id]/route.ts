import { apiRoute } from '@/lib/http/api-route';
import { getVideoBatch } from '@/lib/video/batch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ id: string }>(async (_request, { params }) => {
  return { batch: getVideoBatch(params.id) };
});
