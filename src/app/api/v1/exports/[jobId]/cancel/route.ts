import { apiRoute } from '@/lib/http/api-route';
import { cancelExportJob } from '@/lib/export/jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = apiRoute<{ jobId: string }>(async (_request, { params }) => {
  const job = await cancelExportJob(params.jobId);
  return { job };
});
