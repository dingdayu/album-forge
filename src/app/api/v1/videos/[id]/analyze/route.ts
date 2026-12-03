import { getVideo } from '@/lib/video/service';
import { updateVideoAnalysis as updateAnalysis } from '@/lib/video/repository';
import { isVideoAnalysisActive, startVideoAnalysis } from '@/lib/video/jobs';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = apiRoute<{ id: string }>(async (_request, { params }) => {
  const video = await getVideo(params.id);
  if (isVideoAnalysisActive(params.id)) {
    return { video, started: false };
  }
  await updateAnalysis(params.id, {
    analysisStatus: 'queued',
    analysisStage: 'queued',
    analysisProgress: 0,
    analysisError: null,
    analysisResult: null,
    analyzedAt: null,
  });
  const started = startVideoAnalysis(params.id);
  return { video: await getVideo(params.id), started };
});
