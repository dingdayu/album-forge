import type {
  AssetDetail,
  AssetListQuery,
  AssetListResponse,
  ImportAssetResponse,
} from '@/lib/assets/types';
import { apiGet, apiPostJson, apiUpload } from '@/lib/api/client';

function queryString(query: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') {
      params.set(key, String(value));
    }
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export const libraryApi = {
  list: (query: AssetListQuery, signal?: AbortSignal) =>
    apiGet<AssetListResponse>(
      `/api/v1/assets${queryString({
        q: query.q,
        sort: query.sort,
        order: query.order,
        from: query.from,
        to: query.to,
        hasGps: query.hasGps,
        camera: query.camera,
        source: query.source,
        offset: query.offset,
        limit: query.limit,
      })}`,
      { signal },
    ),

  detail: (id: string, signal?: AbortSignal) =>
    apiGet<AssetDetail>(`/api/v1/assets/${encodeURIComponent(id)}`, { signal }),

  upload: (file: File, allowDuplicate = false) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('allowDuplicate', String(allowDuplicate));
    return apiUpload<ImportAssetResponse>('/api/v1/assets/upload', formData);
  },

  importFromRoot: (root: string, path: string, allowDuplicate = false) =>
    apiPostJson<ImportAssetResponse>('/api/v1/assets/import', {
      root,
      path,
      allowDuplicate,
    }),
};
