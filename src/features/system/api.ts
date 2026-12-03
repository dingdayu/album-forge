import type { ReadinessResponse, SystemInfoResponse } from '@/lib/api-types';
import { apiGet } from '@/lib/api/client';

export const systemApi = {
  getInfo: (signal?: AbortSignal) => apiGet<SystemInfoResponse>('/api/v1/system/info', { signal }),

  // A degraded readiness probe answers 503 with the same body shape.
  getReadiness: (signal?: AbortSignal) =>
    apiGet<ReadinessResponse>('/api/v1/health/ready', {
      signal,
      allowStatus: [503],
    }),
};
