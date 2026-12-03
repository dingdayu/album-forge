import { analyzePhotoAsset } from '@/lib/ai/photo-analysis';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = apiRoute<{ id: string }>(async (_request, { params }) => {
  return analyzePhotoAsset(params.id);
});
