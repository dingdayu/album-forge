/**
 * Public contract for background PDF export jobs.
 *
 * The durable row lives in `export_jobs`; the worker is in-process for v1, so
 * a restart leaves a queued/running row that can be retried.
 */

export type ExportJobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export type ExportColorSpace = 'srgb' | 'cmyk';

export interface ExportJobSettings {
  dpi: number;
  pageIds: string[];
  cropMarks: boolean;
  bleedArtwork: boolean;
  format: 'pdf';
  colorSpace: ExportColorSpace;
  filename: string;
}

export interface ExportJobSummary {
  id: string;
  albumId: string;
  status: ExportJobStatus;
  format: 'pdf';
  progress: number;
  error: string | null;
  settings: ExportJobSettings;
  outputSizeBytes: number | null;
  downloadUrl: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  canCancel: boolean;
  canRetry: boolean;
  canDownload: boolean;
}

export interface ExportJobResponse {
  job: ExportJobSummary;
}

export interface ExportJobListResponse {
  items: ExportJobSummary[];
}

export interface CreateExportJobInput {
  dpi?: number;
  pageIds?: string[];
  cropMarks?: boolean;
  bleedArtwork?: boolean;
  colorSpace?: ExportColorSpace;
}
