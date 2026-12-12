import 'server-only';

import sharp from 'sharp';

import { getAiConfig } from '@/lib/ai/settings';
import { getStorage } from '@/lib/storage';
import { AppError, NotFoundError, errorMessage, sanitizeErrorMessage } from '@/lib/errors';
import { getVideo } from './service';
import { extractFrameJpeg, runFfmpegBuffer } from './probe';
import { getVideoStorageRow, updateVideoAnalysis } from './repository';
import { withVideoSource } from './source';
import { rankVideoCandidates } from './ai-rank';
import { decodeMotionPeaks } from './motion';
import type { VideoAnalysisResult, VideoAudioPeak, VideoCandidate, VideoScene } from './types';

const MAX_SCENES = 200;
const MAX_CANDIDATES = 60;
const MIN_SCENE_MS = 700;
const CANDIDATE_MAX_DIMENSION = 720;

interface CandidateDraft {
  sceneIndex: number;
  timestampMs: number;
}

function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new AppError(499, 'video_analysis_cancelled', 'video analysis was cancelled');
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

async function setStage(
  id: string,
  stage: string,
  progress: number,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await updateVideoAnalysis(id, {
    analysisStatus: 'running',
    analysisStage: stage,
    analysisProgress: Math.round(clamp(progress, 0, 99)),
    ...extra,
  });
}

async function detectScenes(
  filePath: string,
  durationMs: number,
  signal: AbortSignal,
): Promise<VideoScene[]> {
  assertNotAborted(signal);
  let cuts: number[] = [];
  try {
    const { stderr } = await runFfmpegBuffer(
      [
        '-v',
        'info',
        '-i',
        filePath,
        '-vf',
        "scale=-2:360,select='gt(scene,0.3)',showinfo",
        '-an',
        '-f',
        'null',
        '-',
      ],
      10 * 60_000,
    );
    cuts = [...stderr.matchAll(/pts_time:([0-9]+(?:\.[0-9]+)?)/g)]
      .map((match) => Math.round(Number(match[1]) * 1000))
      .filter((value) => Number.isFinite(value) && value > 0 && value < durationMs);
  } catch {
    cuts = [];
  }
  assertNotAborted(signal);

  const selected: number[] = [];
  for (const cut of cuts.toSorted((a, b) => a - b)) {
    if (selected.length >= MAX_SCENES - 1) break;
    if (selected.length === 0 || cut - selected[selected.length - 1]! >= MIN_SCENE_MS) {
      selected.push(cut);
    }
  }
  if (selected.length === 0) {
    const interval = Math.max(2000, Math.floor(durationMs / 8));
    for (let at = interval; at < durationMs; at += interval) {
      selected.push(at);
      if (selected.length >= 8) break;
    }
  }

  const boundaries = [0, ...selected, durationMs];
  const scenes: VideoScene[] = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const startMs = boundaries[index]!;
    const endMs = boundaries[index + 1]!;
    if (endMs - startMs < 300) continue;
    scenes.push({
      index: scenes.length,
      startMs,
      endMs,
      score: 1,
      keyframeMs: Math.round(startMs + (endMs - startMs) / 2),
    });
  }
  return scenes;
}

export function buildCandidateDrafts(scenes: readonly VideoScene[]): CandidateDraft[] {
  const drafts: CandidateDraft[] = [];
  for (const scene of scenes) {
    const span = scene.endMs - scene.startMs;
    const positions = span > 2200 ? [0.32, 0.68] : [0.5];
    for (const position of positions) {
      drafts.push({
        sceneIndex: scene.index,
        timestampMs: Math.round(scene.startMs + span * position),
      });
      if (drafts.length >= MAX_CANDIDATES) return drafts;
    }
  }
  return drafts;
}

export async function scoreFrame(bytes: Buffer): Promise<{ score: number; reasons: string[] }> {
  const stats = await sharp(bytes).stats();
  const mean =
    stats.channels.reduce((sum, channel) => sum + channel.mean, 0) / stats.channels.length;
  const colorSpread =
    stats.channels.reduce((sum, channel) => sum + channel.stdev, 0) / stats.channels.length;
  const laplacian = await sharp(bytes)
    .greyscale()
    .convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0] })
    .stats();
  const sharpness = laplacian.channels[0]?.stdev ?? 0;

  const sharpScore = clamp(sharpness / (sharpness + 12), 0, 1);
  const exposureScore = clamp(1 - Math.abs(mean - 128) / 128, 0, 1);
  const colorScore = clamp(colorSpread / 65, 0, 1);
  const score = clamp(sharpScore * 0.55 + exposureScore * 0.25 + colorScore * 0.2, 0, 1);

  const reasons: string[] = [];
  if (sharpScore > 0.55) reasons.push('sharp');
  if (exposureScore > 0.7) reasons.push('well exposed');
  if (colorScore > 0.45) reasons.push('colourful');
  if (reasons.length === 0) reasons.push('scene representative');
  return { score: Math.round(score * 1000) / 1000, reasons };
}

async function decodeAudioPeaks(
  filePath: string,
  hasAudio: boolean,
  signal: AbortSignal,
): Promise<VideoAudioPeak[]> {
  if (!hasAudio) return [];
  assertNotAborted(signal);
  try {
    const { stdout } = await runFfmpegBuffer(
      ['-v', 'error', '-i', filePath, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'],
      10 * 60_000,
    );
    const sampleRate = 8000;
    const bucketSamples = sampleRate / 2;
    const buckets: VideoAudioPeak[] = [];
    for (let offset = 0; offset + bucketSamples * 2 <= stdout.length; offset += bucketSamples * 2) {
      let sumSquares = 0;
      for (let index = 0; index < bucketSamples; index += 1) {
        const sample = stdout.readInt16LE(offset + index * 2) / 32768;
        sumSquares += sample * sample;
      }
      const energy = Math.sqrt(sumSquares / bucketSamples);
      buckets.push({ timestampMs: Math.round((offset / 2 / sampleRate) * 1000), energy });
    }
    if (buckets.length === 0) return [];
    const mean = buckets.reduce((sum, bucket) => sum + bucket.energy, 0) / buckets.length;
    const variance =
      buckets.reduce((sum, bucket) => sum + (bucket.energy - mean) ** 2, 0) / buckets.length;
    const threshold = mean + Math.sqrt(variance) * 0.8;
    return buckets
      .filter((bucket) => bucket.energy > threshold && bucket.energy > 0.01)
      .toSorted((left, right) => right.energy - left.energy)
      .slice(0, 24)
      .toSorted((left, right) => left.timestampMs - right.timestampMs)
      .map((bucket) => ({ ...bucket, energy: Math.round(bucket.energy * 1000) / 1000 }));
  } catch {
    return [];
  }
}

export function staleCandidateKeys(
  videoId: string,
  previous: readonly VideoCandidate[],
  current: readonly VideoCandidate[],
): string[] {
  const keep = new Set(current.map((candidate) => candidate.id));
  return previous
    .filter((candidate) => !keep.has(candidate.id))
    .map((candidate) => `videos/${videoId}/candidates/${candidate.id}.jpg`);
}

export async function runVideoAnalysis(id: string, signal: AbortSignal): Promise<void> {
  const video = await getVideo(id);
  const row = await getVideoStorageRow(id);
  if (!row) {
    throw new NotFoundError('video not found', { videoId: id });
  }
  const storage = getStorage();

  try {
    await withVideoSource(row.storageKey, async (filePath) => {
      await setStage(id, 'scenes', 8);
      const scenes = await detectScenes(filePath, video.durationMs, signal);
      assertNotAborted(signal);

      await setStage(id, 'audio', 16);
      const audioPeaks = await decodeAudioPeaks(filePath, video.hasAudio, signal);
      assertNotAborted(signal);

      await setStage(id, 'motion', 24);
      const motionPeaks = await decodeMotionPeaks(filePath, signal);
      assertNotAborted(signal);

      await setStage(id, 'candidates', 30);
      const drafts = buildCandidateDrafts(scenes);
      const candidates: VideoCandidate[] = [];
      const previews = new Map<string, Uint8Array>();
      for (const [index, draft] of drafts.entries()) {
        assertNotAborted(signal);
        const preview = await extractFrameJpeg(filePath, draft.timestampMs, {
          maxDimension: CANDIDATE_MAX_DIMENSION,
          quality: 3,
        });
        const candidateId = String(draft.timestampMs);
        const thumbnailKey = `videos/${id}/candidates/${candidateId}.jpg`;
        await storage.put(thumbnailKey, preview, 'image/jpeg');
        previews.set(candidateId, preview);
        const scored = await scoreFrame(preview);
        const audioBoost = audioPeaks.some(
          (peak) => Math.abs(peak.timestampMs - draft.timestampMs) <= 1500,
        );
        const motionBoost = motionPeaks.some(
          (peak) => Math.abs(peak.timestampMs - draft.timestampMs) <= 1200,
        );
        const reasons = [...scored.reasons];
        if (audioBoost) reasons.push('audio peak');
        if (motionBoost) reasons.push('motion');
        candidates.push({
          id: candidateId,
          sceneIndex: draft.sceneIndex,
          timestampMs: draft.timestampMs,
          score:
            Math.round(
              clamp(scored.score + (audioBoost ? 0.08 : 0) + (motionBoost ? 0.05 : 0), 0, 1) * 1000,
            ) / 1000,
          reasons,
          widthPx: video.widthPx,
          heightPx: video.heightPx,
          thumbnailUrl: `/api/v1/videos/${id}/candidates/${candidateId}`,
        });
        await setStage(id, 'candidates', 30 + ((index + 1) / Math.max(1, drafts.length)) * 55);
      }

      assertNotAborted(signal);
      let rankedCandidates = candidates;
      let aiRanking: VideoAnalysisResult['aiRanking'] = null;
      if (getAiConfig().videoRanking && getAiConfig().configured) {
        await setStage(id, 'ai', 92);
        const ranked = await rankVideoCandidates({ candidates, previews, signal });
        rankedCandidates = ranked.candidates;
        aiRanking = ranked.ranking;
      }

      assertNotAborted(signal);
      const staleKeys = staleCandidateKeys(
        id,
        video.analysisResult?.candidates ?? [],
        rankedCandidates,
      );
      if (staleKeys.length > 0) {
        await Promise.allSettled(staleKeys.map((key) => storage.delete(key)));
      }
      const result: VideoAnalysisResult = {
        schemaVersion: 1,
        durationMs: video.durationMs,
        analyzedAt: new Date().toISOString(),
        scenes,
        candidates: rankedCandidates,
        audioPeaks,
        motionPeaks,
        aiRanking,
        model: aiRanking?.model ?? null,
      };
      await updateVideoAnalysis(id, {
        analysisStatus: 'succeeded',
        analysisStage: 'ready',
        analysisProgress: 100,
        analysisError: null,
        analysisResult: result as unknown as Record<string, unknown>,
        analyzedAt: new Date(),
      });
    });
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof AppError && error.code === 'video_analysis_cancelled')
    ) {
      await updateVideoAnalysis(id, {
        analysisStatus: 'cancelled',
        analysisStage: 'cancelled',
        analysisError: 'analysis cancelled',
      });
      return;
    }
    await updateVideoAnalysis(id, {
      analysisStatus: 'failed',
      analysisStage: 'failed',
      analysisError: sanitizeErrorMessage(errorMessage(error)),
    });
    throw error;
  }
}
