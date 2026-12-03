import { apiGet, apiPostJson, apiUpload } from '@/lib/api/client';
import type { FilesystemRootInfo } from '@/lib/api-types';
import type {
  VideoBatchListResponse,
  VideoBatchResponse,
  VideoBatchStartInput,
  VideoBatchStartResponse,
} from '@/lib/video/batch-types';
import type {
  VideoAnalysisResponse,
  VideoDetail,
  VideoFrameImportResponse,
  VideoImportResponse,
  VideoListResponse,
} from '@/lib/video/types';

function queryString(query: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

const VIDEOS_PATH = '/api/v1/videos';
const VIDEO_BATCHES_PATH = `${VIDEOS_PATH}/batch`;

export const videosApi = {
  list: (query: { limit?: number; offset?: number } = {}, signal?: AbortSignal) =>
    apiGet<VideoListResponse>(`${VIDEOS_PATH}${queryString(query)}`, { signal }),

  detail: (id: string, signal?: AbortSignal) =>
    apiGet<{ video: VideoDetail }>(`${VIDEOS_PATH}/${encodeURIComponent(id)}`, { signal }),

  analyze: (id: string) =>
    apiPostJson<VideoAnalysisResponse>(`${VIDEOS_PATH}/${encodeURIComponent(id)}/analyze`, {}),

  cancel: (id: string) =>
    apiPostJson<{ video: VideoDetail; cancelled: boolean }>(
      `${VIDEOS_PATH}/${encodeURIComponent(id)}/cancel`,
      {},
    ),

  frames: (id: string, timestampsMs: number[]) =>
    apiPostJson<VideoFrameImportResponse>(`${VIDEOS_PATH}/${encodeURIComponent(id)}/frames`, {
      timestampsMs,
    }),

  upload: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiUpload<VideoImportResponse>('/api/v1/assets/upload', form, {
      allowStatus: [200, 201],
    });
  },

  startBatch: (input: VideoBatchStartInput) =>
    apiPostJson<VideoBatchStartResponse>(VIDEO_BATCHES_PATH, input),

  listBatches: (signal?: AbortSignal) =>
    apiGet<VideoBatchListResponse>(VIDEO_BATCHES_PATH, { signal }),

  getBatch: (id: string, signal?: AbortSignal) =>
    apiGet<VideoBatchResponse>(`${VIDEO_BATCHES_PATH}/${encodeURIComponent(id)}`, { signal }),

  pauseBatch: (id: string) =>
    apiPostJson<VideoBatchResponse>(`${VIDEO_BATCHES_PATH}/${encodeURIComponent(id)}/pause`, {}),

  resumeBatch: (id: string) =>
    apiPostJson<VideoBatchResponse>(`${VIDEO_BATCHES_PATH}/${encodeURIComponent(id)}/resume`, {}),

  cancelBatch: (id: string) =>
    apiPostJson<VideoBatchResponse>(`${VIDEO_BATCHES_PATH}/${encodeURIComponent(id)}/cancel`, {}),

  retryBatch: (id: string) =>
    apiPostJson<VideoBatchResponse>(`${VIDEO_BATCHES_PATH}/${encodeURIComponent(id)}/retry`, {}),

  roots: (signal?: AbortSignal) =>
    apiGet<FilesystemRootInfo[]>('/api/v1/filesystem/roots', { signal }),
};
