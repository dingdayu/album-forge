/**
 * API response types shared by the server routes and the browser client.
 * This module must stay free of server-only imports.
 */

export interface HealthCheck {
  name: string;
  status: 'ok' | 'error';
  latencyMs: number | null;
  detail: string | null;
}

export interface ReadinessResponse {
  status: 'ready' | 'degraded';
  version: string;
  checks: HealthCheck[];
  checkedAt: string;
}

export interface LiveResponse {
  status: 'ok';
  service: string;
  version: string;
  environment: string;
  time: string;
}

export interface VersionResponse {
  service: string;
  version: string;
  apiVersion: string;
  environment: string;
}

export interface FeatureFlags {
  photoLibrary: boolean;
  albumDesigner: boolean;
  aiAssistant: boolean;
  printExport: boolean;
}

export interface FilesystemRootInfo {
  id: string;
  label: string;
  readOnly: boolean;
  available: boolean;
}

export interface FilesystemEntry {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  isImage: boolean;
  sizeBytes: number | null;
  modifiedAt: string | null;
  extension: string | null;
  isSymlink: boolean;
}

export interface DirectoryListing {
  root: FilesystemRootInfo;
  path: string;
  parent: string | null;
  entries: FilesystemEntry[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface AiStatus {
  configured: boolean;
  provider: string;
  baseUrlHost: string | null;
  visionModel: string | null;
  textModel: string | null;
  structuredOutputs: boolean;
  mastraAgents: string[];
}

export interface AiSettingsView {
  provider: 'openai-compatible';
  baseUrl: string;
  hasApiKey: boolean;
  visionModel: string;
  textModel: string;
  timeoutSeconds: number;
  maxConcurrency: number;
  maxRetries: number;
  supportsStructuredOutputs: boolean;
  imageMaxDimension: number;
  videoRanking: boolean;
  videoMaxFrames: number;
  configured: boolean;
  source: 'database' | 'environment';
}

export interface AiSettingsResponse {
  settings: AiSettingsView;
}

export interface SystemInfoResponse {
  name: string;
  version: string;
  apiVersion: string;
  environment: string;
  storageBackend: 'local' | 's3';
  aiConfigured: boolean;
  ai: AiStatus;
  maxUploadMb: number;
  filesystemRoots: FilesystemRootInfo[];
  features: FeatureFlags;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details: Record<string, unknown>;
  request_id: string | null;
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody;
}
