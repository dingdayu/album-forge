import type { AiSettingsResponse, ReadinessResponse, SystemInfoResponse } from '@/lib/api-types';
import { apiGet, apiPostJson, apiPutJson } from '@/lib/api/client';

export interface UpdateAiSettingsInput {
  baseUrl?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  visionModel?: string;
  textModel?: string;
  timeoutSeconds?: number;
  maxConcurrency?: number;
  maxRetries?: number;
  supportsStructuredOutputs?: boolean;
  imageMaxDimension?: number;
  videoRanking?: boolean;
  videoMaxFrames?: number;
}

export interface AiTestResponse {
  ok: boolean;
  text: string;
  model: string;
}

export const systemApi = {
  getInfo: (signal?: AbortSignal) => apiGet<SystemInfoResponse>('/api/v1/system/info', { signal }),

  getAiSettings: (signal?: AbortSignal) =>
    apiGet<AiSettingsResponse>('/api/v1/ai/settings', { signal }),

  updateAiSettings: (input: UpdateAiSettingsInput) =>
    apiPutJson<AiSettingsResponse>('/api/v1/ai/settings', input),

  testAi: () => apiPostJson<AiTestResponse>('/api/v1/ai/test', {}),

  // A degraded readiness probe answers 503 with the same body shape.
  getReadiness: (signal?: AbortSignal) =>
    apiGet<ReadinessResponse>('/api/v1/health/ready', {
      signal,
      allowStatus: [503],
    }),
};
