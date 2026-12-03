import { getVideo } from '@/lib/video/service';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ id: string }>(async (_request, { params }) => ({
  video: await getVideo(params.id),
}));
