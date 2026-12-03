import { getVideo } from '@/lib/video/service';
import { updateVideoAnalysis } from '@/lib/video/repository';
import { cancelVideoAnalysis } from '@/lib/video/jobs';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = apiRoute<{ id: string }>(async (_request, { params }) => {
  const cancelled = cancelVideoAnalysis(params.id);
  if (cancelled) {
    await updateVideoAnalysis(params.id, {
      analysisStatus: 'cancelled',
      analysisStage: 'cancelled',
      analysisError: 'analysis cancelled',
    });
  }
  return { video: await getVideo(params.id), cancelled };
});
