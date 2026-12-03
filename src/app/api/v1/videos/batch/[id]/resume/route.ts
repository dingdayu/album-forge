import { apiRoute } from '@/lib/http/api-route';
import { resumeVideoBatch } from '@/lib/video/batch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = apiRoute<{ id: string }>(async (_request, { params }) => {
  return { batch: resumeVideoBatch(params.id) };
});
