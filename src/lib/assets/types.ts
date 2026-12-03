export type AssetSourceType = 'filesystem' | 'upload' | 's3' | 'external';

export interface AssetSummary {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  capturedAt: string | null;
  importedAt: string;
  cameraMake: string | null;
  cameraModel: string | null;
  hasGps: boolean;
  sourceType: AssetSourceType;
  checksumSha256: string;
  thumbnailUrl: string;
  contentUrl: string;
}

export interface AssetMetadataDetail {
  capturedAt: string | null;
  cameraMake: string | null;
  cameraModel: string | null;
  lens: string | null;
  orientation: number | null;
  gps: { latitude: number; longitude: number } | null;
}

export interface AssetDetail extends AssetSummary {
  metadata: AssetMetadataDetail | null;
}

export interface AssetListResponse {
  items: AssetSummary[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface ImportAssetResponse {
  asset: AssetSummary;
  duplicate: boolean;
}

export interface AssetListQuery {
  q?: string;
  sort?: 'filename' | 'capturedAt' | 'importedAt' | 'fileSize';
  order?: 'asc' | 'desc';
  from?: string;
  to?: string;
  hasGps?: boolean;
  camera?: string;
  source?: AssetSourceType;
  offset?: number;
  limit?: number;
}

export function assetThumbnailUrl(id: string): string {
  return `/api/v1/assets/${id}/thumbnail`;
}

export function assetContentUrl(id: string): string {
  return `/api/v1/assets/${id}/content`;
}
