import { apiRoute } from '@/lib/http/api-route';
import { getExportJob } from '@/lib/export/jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ jobId: string }>(async (_request, { params }) => {
  const job = await getExportJob(params.jobId);
  return { job };
});
