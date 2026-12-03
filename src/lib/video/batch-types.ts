/**
 * Public contract for manual video analysis batches.
 *
 * A batch is an in-process queue with a durable per-video state in
 * `video_assets`. Batch metadata is intentionally ephemeral; after a restart
 * the user can start a new batch for queued/failed videos.
 */

export type VideoBatchStatus = 'running' | 'paused' | 'completed' | 'cancelled';

export type VideoBatchItemStatus =
  'pending' | 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'skipped';

export interface VideoBatchItem {
  videoId: string;
  filename: string;
  status: VideoBatchItemStatus;
  progress: number;
  stage: string | null;
  error: string | null;
}

export interface VideoBatch {
  id: string;
  status: VideoBatchStatus;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  total: number;
  completed: number;
  failed: number;
  skipped: number;
  currentVideoId: string | null;
  canPause: boolean;
  canResume: boolean;
  canCancel: boolean;
  items: VideoBatchItem[];
}

export interface VideoBatchStartInput {
  /** Existing library videos to analyze. */
  videoIds?: string[];
  /** Or scan a configured server folder for video files. */
  rootId?: string;
  path?: string;
  recursive?: boolean;
}

export interface VideoBatchStartResponse {
  batch: VideoBatch;
  imported: number;
  duplicates: number;
  skipped: number;
}

export interface VideoBatchListResponse {
  items: VideoBatch[];
}

export interface VideoBatchResponse {
  batch: VideoBatch;
}
