/**
 * Public contract for background export jobs.
 *
 * The durable row lives in `export_jobs`; the worker is in-process for v1, so
 * a restart leaves a queued/running row that can be retried.
 */

import type { PhotoExportOrientation, PhotoExportSize } from './photo-types';

export type ExportJobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export type ExportColorSpace = 'srgb' | 'cmyk';

/**
 * `pdf` renders album pages into one PDF; `images` renders each placed frame
 * into its own JPG and packs them into a ZIP for photo-lab printing.
 */
export type ExportJobFormat = 'pdf' | 'images';

export interface ExportJobSettings {
  dpi: number;
  pageIds: string[];
  cropMarks: boolean;
  registrationMarks: boolean;
  colorBars: boolean;
  includeSlug: boolean;
  bleedArtwork: boolean;
  format: ExportJobFormat;
  colorSpace: ExportColorSpace;
  /** Per-photo export size; only used when `format` is `images`. */
  photoSize?: PhotoExportSize;
  /** Per-photo paper orientation; only used when `format` is `images`. */
  photoOrientation?: PhotoExportOrientation;
  filename: string;
}

export interface ExportJobSummary {
  id: string;
  albumId: string;
  status: ExportJobStatus;
  format: ExportJobFormat;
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
  /** Defaults to `pdf`. */
  format?: ExportJobFormat;
  dpi?: number;
  pageIds?: string[];
  cropMarks?: boolean;
  registrationMarks?: boolean;
  colorBars?: boolean;
  includeSlug?: boolean;
  bleedArtwork?: boolean;
  colorSpace?: ExportColorSpace;
  /** Photo size for `format: 'images'` (defaults to 4-inch). */
  size?: PhotoExportSize;
  /** Photo paper orientation for `format: 'images'` (defaults to auto). */
  orientation?: PhotoExportOrientation;
}
