import { ApiError, apiDelete, apiGet, apiPatchJson, apiPostJson } from '@/lib/api/client';
import type { PhotoAnalysis } from '@/lib/ai/schemas';
import type {
  CreateExportJobInput,
  ExportJobListResponse,
  ExportJobResponse,
} from '@/lib/export/job-types';
import type { AlbumValidationResult } from '@/lib/export/types';
import type { PhotoExportOrientation, PhotoExportSize } from '@/lib/export/photo-types';
import type {
  AlbumDetail,
  AlbumListResponse,
  AlbumPageDetail,
  AlbumStatus,
  FrameInput,
  TextInput,
  TemplateCategory,
  TemplateDetail,
  TemplateListResponse,
} from '@/lib/albums/types';

export type {
  AlbumDetail,
  AlbumListResponse,
  AlbumPageDetail,
  AlbumStatus,
  AlbumSummary,
  FrameDetail,
  FrameInput,
  TemplateDetail,
  TemplateSummary,
  TextDetail,
  TextInput,
} from '@/lib/albums/types';

export type {
  CreateExportJobInput,
  ExportJobListResponse,
  ExportJobResponse,
  ExportJobStatus,
  ExportJobSummary,
} from '@/lib/export/job-types';

export type AlbumOrientation = 'portrait' | 'landscape';

export interface AlbumListQuery {
  limit: number;
  offset: number;
}

export interface CreateAlbumInput {
  name: string;
  description?: string;
  orientation?: AlbumOrientation;
  pageWidthMm?: number;
  pageHeightMm?: number;
  dpi?: number;
  bleedMm?: number;
  safeMarginMm?: number;
  spineMm?: number;
  templateSlug?: string;
}

export interface CreateAlbumResponse {
  album: AlbumDetail;
}

export interface AlbumDetailResponse {
  album: AlbumDetail;
}

export interface UpdateAlbumInput {
  revision: number;
  name?: string;
  description?: string;
  status?: AlbumStatus;
  background?: unknown;
  settings?: unknown;
}

export interface AddPageInput {
  templateSlug?: string;
  position?: number;
  name?: string;
}

export interface UpdatePageInput {
  templateSlug?: string;
  name?: string;
  background?: unknown;
  frames?: FrameInput[];
  texts?: TextInput[];
}

export interface AlbumPageResponse {
  page: AlbumPageDetail;
  albumRevision?: number;
}

export interface TemplateDetailResponse {
  template: TemplateDetail;
}

export interface ExportPdfInput {
  dpi: number;
  pageIds?: string[];
  cropMarks?: boolean;
  registrationMarks?: boolean;
  colorBars?: boolean;
  includeSlug?: boolean;
  bleedArtwork?: boolean;
  colorSpace?: 'srgb' | 'cmyk';
}

export interface ExportPdfResponse {
  blob: Blob;
  filename: string;
  pages: number;
  dpi: number;
}

export interface ExportPhotosInput {
  size?: PhotoExportSize;
  orientation?: PhotoExportOrientation;
  dpi?: number;
  pageIds?: string[];
}

export interface ExportPhotosResponse {
  blob: Blob;
  filename: string;
  photos: number;
  pages: number;
}

export interface PhotoAnalysisResponse {
  analysis: PhotoAnalysis;
  cached: boolean;
  model: string;
}

const ALBUMS_PATH = '/api/v1/albums';
const TEMPLATES_PATH = '/api/v1/templates';
const EXPORTS_PATH = '/api/v1/exports';

function queryString(query: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') {
      params.set(key, String(value));
    }
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

function albumPath(id: string): string {
  return `${ALBUMS_PATH}/${encodeURIComponent(id)}`;
}

function pagePath(id: string, pageId: string): string {
  return `${albumPath(id)}/pages/${encodeURIComponent(pageId)}`;
}

function exportJobPath(jobId: string): string {
  return `${EXPORTS_PATH}/${encodeURIComponent(jobId)}`;
}

export const albumsApi = {
  list: (query: AlbumListQuery, signal?: AbortSignal) =>
    apiGet<AlbumListResponse>(
      `${ALBUMS_PATH}${queryString({ limit: query.limit, offset: query.offset })}`,
      { signal },
    ),

  create: (input: CreateAlbumInput) => apiPostJson<CreateAlbumResponse>(ALBUMS_PATH, input),

  detail: (id: string, signal?: AbortSignal) =>
    apiGet<AlbumDetailResponse>(albumPath(id), { signal }),

  update: (id: string, input: UpdateAlbumInput) =>
    apiPatchJson<AlbumDetailResponse>(albumPath(id), input),

  remove: (id: string) => apiDelete(albumPath(id)),

  templates: (
    query: { category?: TemplateCategory; orientation?: AlbumOrientation } = {},
    signal?: AbortSignal,
  ) =>
    apiGet<TemplateListResponse>(
      `${TEMPLATES_PATH}${queryString({
        category: query.category,
        orientation: query.orientation,
      })}`,
      { signal },
    ),

  template: (slug: string, signal?: AbortSignal) =>
    apiGet<TemplateDetailResponse>(`${TEMPLATES_PATH}/${encodeURIComponent(slug)}`, { signal }),

  addPage: (id: string, input: AddPageInput) =>
    apiPostJson<AlbumPageResponse>(`${albumPath(id)}/pages`, input),

  updatePage: (id: string, pageId: string, input: UpdatePageInput) =>
    apiPatchJson<AlbumPageResponse>(pagePath(id, pageId), input),

  deletePage: (id: string, pageId: string) => apiDelete(pagePath(id, pageId)),

  analyzeAsset: (assetId: string) =>
    apiPostJson<PhotoAnalysisResponse>(`/api/v1/assets/${encodeURIComponent(assetId)}/analyze`, {}),

  validate: (id: string, signal?: AbortSignal) =>
    apiGet<AlbumValidationResult>(`${albumPath(id)}/validation`, { signal }),

  pageRenderUrl: (id: string, pageId: string, dpi: number) =>
    `${pagePath(id, pageId)}/render?dpi=${encodeURIComponent(String(dpi))}`,

  exportPdf: async (id: string, input: ExportPdfInput): Promise<ExportPdfResponse> => {
    const response = await fetch(`${albumPath(id)}/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/pdf' },
      body: JSON.stringify(input),
      cache: 'no-store',
    });
    if (!response.ok) {
      let message = `Export failed with status ${response.status}`;
      let code = 'export_failed';
      try {
        const body = (await response.json()) as { error?: { message?: string; code?: string } };
        message = body.error?.message ?? message;
        code = body.error?.code ?? code;
      } catch {
        // Keep the status fallback.
      }
      throw new ApiError(message, { status: response.status, code });
    }
    const disposition = response.headers.get('content-disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disposition);
    return {
      blob: await response.blob(),
      filename: match?.[1] ?? 'album.pdf',
      pages: Number(response.headers.get('x-albumforge-pages') ?? '0'),
      dpi: Number(response.headers.get('x-albumforge-dpi') ?? input.dpi),
    };
  },

  exportPhotos: async (id: string, input: ExportPhotosInput): Promise<ExportPhotosResponse> => {
    const response = await fetch(`${albumPath(id)}/photos/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/zip' },
      body: JSON.stringify(input),
      cache: 'no-store',
    });
    if (!response.ok) {
      let message = `Photo export failed with status ${response.status}`;
      let code = 'photo_export_failed';
      try {
        const body = (await response.json()) as { error?: { message?: string; code?: string } };
        message = body.error?.message ?? message;
        code = body.error?.code ?? code;
      } catch {
        // Keep the status fallback.
      }
      throw new ApiError(message, { status: response.status, code });
    }
    const disposition = response.headers.get('content-disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disposition);
    return {
      blob: await response.blob(),
      filename: match?.[1] ?? 'album-photos.zip',
      photos: Number(response.headers.get('x-albumforge-photos') ?? '0'),
      pages: Number(response.headers.get('x-albumforge-pages') ?? '0'),
    };
  },

  createExportJob: (id: string, input: CreateExportJobInput) =>
    apiPostJson<ExportJobResponse>(`${albumPath(id)}/exports`, input),

  listExportJobs: (id: string, signal?: AbortSignal) =>
    apiGet<ExportJobListResponse>(`${albumPath(id)}/exports`, { signal }),

  getExportJob: (jobId: string, signal?: AbortSignal) =>
    apiGet<ExportJobResponse>(exportJobPath(jobId), { signal }),

  cancelExportJob: (jobId: string) =>
    apiPostJson<ExportJobResponse>(`${exportJobPath(jobId)}/cancel`, {}),

  retryExportJob: (jobId: string) =>
    apiPostJson<ExportJobResponse>(`${exportJobPath(jobId)}/retry`, {}),

  exportDownloadUrl: (jobId: string) => `${exportJobPath(jobId)}/download`,
};
