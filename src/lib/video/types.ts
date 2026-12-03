export type VideoAnalysisStatus =
  'pending' | 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface VideoScene {
  index: number;
  startMs: number;
  endMs: number;
  score: number;
  keyframeMs: number;
}

export interface VideoCandidate {
  id: string;
  sceneIndex: number;
  timestampMs: number;
  score: number;
  reasons: string[];
  widthPx: number | null;
  heightPx: number | null;
  thumbnailUrl: string;
}

export interface VideoAudioPeak {
  timestampMs: number;
  energy: number;
}

export interface VideoMotionPeak {
  timestampMs: number;
  energy: number;
}

export interface VideoAiRanking {
  model: string;
  /** Number of candidates whose score or reasons changed. */
  applied: number;
}

export interface VideoAnalysisResult {
  schemaVersion: 1;
  durationMs: number;
  analyzedAt: string;
  scenes: VideoScene[];
  candidates: VideoCandidate[];
  audioPeaks: VideoAudioPeak[];
  /** Optional for results produced before motion scoring existed. */
  motionPeaks?: VideoMotionPeak[];
  /** Optional for results produced before AI ranking existed. */
  aiRanking?: VideoAiRanking | null;
  model: string | null;
}

export interface VideoSummary {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  widthPx: number | null;
  heightPx: number | null;
  fps: number | null;
  codec: string | null;
  rotation: number;
  hasAudio: boolean;
  sourceType: string;
  analysisStatus: VideoAnalysisStatus;
  analysisProgress: number;
  analysisStage: string | null;
  analysisError: string | null;
  posterUrl: string;
  streamUrl: string;
  importedAt: string;
}

export interface VideoDetail extends VideoSummary {
  analysisResult: VideoAnalysisResult | null;
  analyzedAt: string | null;
}

export interface VideoListResponse {
  items: VideoSummary[];
  total: number;
}

export interface VideoImportResponse {
  video: VideoSummary;
  duplicate: boolean;
}

export interface VideoAnalysisResponse {
  video: VideoDetail;
  started: boolean;
}

export interface VideoFrameInput {
  timestampMs: number;
}

export interface VideoFrameImportResponse {
  assets: Array<{
    id: string;
    filename: string;
    timestampMs: number;
    duplicate: boolean;
  }>;
}

export function videoPosterUrl(id: string): string {
  return `/api/v1/videos/${id}/poster`;
}

export function videoStreamUrl(id: string): string {
  return `/api/v1/videos/${id}/stream`;
}
