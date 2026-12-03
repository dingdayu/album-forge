import { apiRoute } from '@/lib/http/api-route';
import { retryExportJob } from '@/lib/export/jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = apiRoute<{ jobId: string }>(async (_request, { params }) => {
  const job = await retryExportJob(params.jobId);
  return { job };
});
