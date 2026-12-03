export type ExportIssueSeverity = 'error' | 'warning';

export type ExportIssueCode =
  | 'missing_asset'
  | 'empty_frame'
  | 'frame_outside_page'
  | 'frame_overlap'
  | 'outside_safe_area'
  | 'low_effective_dpi'
  | 'empty_page'
  | 'text_not_rendered';

export interface ExportIssue {
  code: ExportIssueCode;
  severity: ExportIssueSeverity;
  message: string;
  frameId?: string;
  details?: Record<string, string | number | boolean | null>;
}

export interface PageExportMetrics {
  frameCount: number;
  photoCount: number;
  minEffectiveDpi: number | null;
  overlapCount: number;
}

export interface PageValidationResult {
  pageId: string;
  position: number;
  issues: ExportIssue[];
  metrics: PageExportMetrics;
}

export interface AlbumValidationResult {
  albumId: string;
  name: string;
  revision: number;
  dpi: number;
  pages: PageValidationResult[];
  summary: { errors: number; warnings: number; pages: number };
  checkedAt: string;
}

export interface ExportPdfInput {
  dpi?: number;
  pageIds?: string[];
}

export interface ExportPageRender {
  bytes: Uint8Array;
  width: number;
  height: number;
  mimeType: 'image/jpeg';
  dpi: number;
}
