import 'server-only';

import { generateObject, type ImagePart, type TextPart } from 'ai';
import { z } from 'zod';

import { visionModel } from '@/lib/ai/provider';
import { getAiConfig } from '@/lib/ai/settings';
import { env } from '@/lib/config/env';
import { AppError, sanitizeErrorMessage } from '@/lib/errors';
import { logger } from '@/lib/logger';

import type { VideoAiRanking, VideoCandidate } from './types';

/**
 * Semantic ranking is advisory. The local sharp-based score stays the
 * deterministic baseline; a model may nudge it and explain why, and a later
 * explicit step decides whether that nudge survives. Nothing here mutates the
 * analysis pipeline or throws into it.
 */

const DEFAULT_MAX_FRAMES = 8;
const MIN_MAX_FRAMES = 2;
const MAX_MAX_FRAMES = 16;
const MAX_RANKING_IMAGES = 8;

const MIN_BOOST = -0.2;
const MAX_BOOST = 0.3;
/** A boost at or above this is worth surfacing as an "ai pick". */
const AI_PICK_BOOST = 0.05;
/** A boost at or above this is a notable highlight; attach a reason. */
const AI_HIGHLIGHT_BOOST = 0.12;

export interface VideoRankingScore {
  candidateId: string;
  /** Score adjustment in the range -0.2..0.3. Out-of-range values are clamped. */
  boost: number;
  reason?: string;
}

export interface VideoRankingResponse {
  scores: VideoRankingScore[];
}

export interface VideoUnderstandingInput {
  candidates: readonly VideoCandidate[];
  previews: ReadonlyMap<string, Uint8Array>;
  signal?: AbortSignal;
}

export interface VideoUnderstandingProvider {
  readonly kind: 'image-vlm' | 'video-native';
  readonly model: string;
  rank(input: VideoUnderstandingInput): Promise<VideoRankingResponse>;
}

export interface VideoUnderstandingProviderConfig {
  aiConfigured: boolean;
  enabled: boolean;
  nativeModel?: string | undefined;
}

export interface MergeRankingResult {
  candidates: VideoCandidate[];
  /** Number of candidates whose score or reasons changed. */
  applied: number;
}

export interface RankVideoCandidatesInput {
  candidates: readonly VideoCandidate[];
  previews: ReadonlyMap<string, Uint8Array>;
  signal?: AbortSignal;
}

export interface RankVideoCandidatesResult {
  candidates: VideoCandidate[];
  ranking: VideoAiRanking | null;
}

/** Test seam: inject a provider without mutating the process environment. */
export interface RankVideoCandidatesDeps {
  provider?: VideoUnderstandingProvider | null;
}

const MAX_REASON_LENGTH = 240;

const rankingResponseSchema = z.object({
  scores: z
    .array(
      z.object({
        candidateId: z.string(),
        boost: z.number(),
        reason: z.string().optional(),
      }),
    )
    .max(32),
});

type RankingResponseObject = z.infer<typeof rankingResponseSchema>;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function compareIds(left: VideoCandidate, right: VideoCandidate): number {
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

function compareChronological(left: VideoCandidate, right: VideoCandidate): number {
  return left.timestampMs - right.timestampMs || compareIds(left, right);
}

function formatCandidateTimestamp(timestampMs: number): string {
  const safeMs = Math.max(0, Math.round(timestampMs));
  const minutes = Math.floor(safeMs / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  const millis = safeMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function cleanReason(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, MAX_REASON_LENGTH);
}

function uniqueReasons(reasons: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const reason of reasons) {
    const trimmed = reason.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function sameReasons(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((reason, index) => reason === right[index]);
}

/**
 * Pick the strongest local candidates for a vision model, then restore
 * chronological order so prompts and downstream results read like the video.
 * `maxFrames` is clamped to 2..16 to match VIDEO_AI_MAX_FRAMES.
 */
export function selectRankingCandidates(
  candidates: readonly VideoCandidate[],
  maxFrames: number,
): VideoCandidate[] {
  if (candidates.length === 0) return [];
  const requested = finiteOr(Math.trunc(maxFrames), DEFAULT_MAX_FRAMES);
  const limit = clamp(requested, MIN_MAX_FRAMES, MAX_MAX_FRAMES);
  return candidates
    .map((candidate, index) => ({ candidate, index }))
    .toSorted((left, right) => {
      if (right.candidate.score !== left.candidate.score) {
        return right.candidate.score - left.candidate.score;
      }
      if (left.candidate.timestampMs !== right.candidate.timestampMs) {
        return left.candidate.timestampMs - right.candidate.timestampMs;
      }
      return left.index - right.index;
    })
    .slice(0, Math.min(limit, candidates.length))
    .map((entry) => entry.candidate)
    .toSorted(compareChronological);
}

/**
 * Apply model scores to a copy of the candidates. Boosts and final scores are
 * clamped and rounded, and reasons are only added for meaningful changes. No
 * input object is mutated.
 */
export function mergeRanking(
  candidates: readonly VideoCandidate[],
  response: VideoRankingResponse,
): MergeRankingResult {
  const byId = new Map<string, VideoRankingScore>();
  for (const score of response.scores) {
    if (!score || typeof score.candidateId !== 'string') continue;
    const candidateId = score.candidateId.trim();
    if (!candidateId || byId.has(candidateId)) continue;
    byId.set(candidateId, score);
  }

  let applied = 0;
  const merged = candidates.map((candidate) => {
    const entry = byId.get(candidate.id);
    if (!entry) {
      return { ...candidate, reasons: [...candidate.reasons] };
    }

    const boost = clamp(finiteOr(entry.boost, 0), MIN_BOOST, MAX_BOOST);
    const score = round3(clamp(candidate.score + boost, 0, 1));
    const reasons = [...candidate.reasons];

    if (boost >= AI_PICK_BOOST) reasons.push('ai pick');
    if (boost >= AI_HIGHLIGHT_BOOST) {
      const supplied = cleanReason(entry.reason);
      reasons.push(supplied ?? 'ai highlight');
    }

    const deduped = uniqueReasons(reasons);
    if (score !== candidate.score || !sameReasons(deduped, candidate.reasons)) {
      applied += 1;
    }
    return { ...candidate, score, reasons: deduped };
  });

  return { candidates: merged, applied };
}

/** Build the text half of the ranking prompt. Candidates are listed chronologically. */
export function buildRankingPrompt(candidates: readonly VideoCandidate[]): string {
  const ordered = [...candidates].toSorted(compareChronological);
  const lines = ordered.map(
    (candidate) =>
      `- id=${candidate.id} timestamp=${formatCandidateTimestamp(candidate.timestampMs)} (${candidate.timestampMs} ms) localScore=${candidate.score.toFixed(3)}`,
  );

  return [
    'You are reviewing still frames sampled from a home video for a printed album.',
    'Judge each frame on storytelling, visible faces, emotion and composition.',
    '',
    'Return JSON only, shaped like:',
    '{"scores":[{"candidateId":"<id>","boost":<number>,"reason":"<short reason>"}]}',
    '',
    'Rules:',
    '- Score every candidate listed below, keyed by candidateId.',
    '- boost is a numeric adjustment from -0.2 to 0.3; use positive values for stronger album moments.',
    '- reason is optional and must be at most 240 characters.',
    '- This ranking is advisory. It never applies changes automatically; the local score remains the baseline and a later explicit step decides.',
    '',
    'Candidates in chronological order:',
    ...lines,
  ].join('\n');
}

function toRankingResponse(value: RankingResponseObject): VideoRankingResponse {
  const scores: VideoRankingScore[] = [];
  for (const score of value.scores) {
    const candidateId = score.candidateId.trim();
    if (!candidateId) continue;
    const reason = cleanReason(score.reason);
    scores.push({
      candidateId,
      boost: finiteOr(score.boost, 0),
      ...(reason ? { reason } : {}),
    });
  }
  return { scores };
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new AppError(504, 'video_ranking_timeout', 'video ranking timed out')),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Path for a future native video-input model. The environment can select it
 * today, but there is no shipped implementation; calls fail with a stable 501
 * so the adapter boundary is ready without pretending it works.
 */
export class NativeVideoUnderstandingProvider implements VideoUnderstandingProvider {
  readonly kind = 'video-native' as const;
  readonly model: string;

  constructor(model: string) {
    this.model = model;
  }

  rank(): Promise<VideoRankingResponse> {
    return Promise.reject(
      new AppError(
        501,
        'video_native_model_unavailable',
        'native video understanding is not available in this build',
        { model: this.model },
      ),
    );
  }
}

/**
 * Vision-language adapter over candidate JPEGs. It sends up to eight frames
 * with their candidate ids and timestamps, asks for a structured ranking, and
 * leaves all error handling to the caller so analysis stays fail-open.
 */
export class ImageVlmVideoProvider implements VideoUnderstandingProvider {
  readonly kind = 'image-vlm' as const;
  readonly model: string;

  constructor(model: string = getAiConfig().visionModel || 'unknown') {
    this.model = model;
  }

  async rank(input: VideoUnderstandingInput): Promise<VideoRankingResponse> {
    const ordered = [...input.candidates].toSorted(compareChronological);
    const visible: Array<{ candidate: VideoCandidate; preview: Uint8Array }> = [];
    for (const candidate of ordered) {
      if (visible.length >= MAX_RANKING_IMAGES) break;
      const preview = input.previews.get(candidate.id);
      if (!preview || preview.length === 0) continue;
      visible.push({ candidate, preview });
    }

    if (visible.length === 0) {
      throw new AppError(
        422,
        'video_ranking_no_frames',
        'no candidate frames were available for AI ranking',
      );
    }

    const content: Array<TextPart | ImagePart> = [
      { type: 'text', text: buildRankingPrompt(visible.map((entry) => entry.candidate)) },
    ];
    for (const { candidate, preview } of visible) {
      content.push({
        type: 'text',
        text: `Frame for candidate id=${candidate.id} at ${formatCandidateTimestamp(candidate.timestampMs)} (${candidate.timestampMs} ms).`,
      });
      content.push({ type: 'image', image: preview, mediaType: 'image/jpeg' });
    }

    const config = getAiConfig();
    const result = await withTimeout(
      generateObject({
        model: visionModel(),
        schema: rankingResponseSchema,
        schemaName: 'VideoCandidateRanking',
        schemaDescription: 'Advisory semantic ranking of video candidate frames.',
        messages: [{ role: 'user', content }],
        maxRetries: config.maxRetries,
        abortSignal: input.signal,
      }),
      config.timeoutSeconds * 1000,
    );

    return toRankingResponse(result.object);
  }
}

export function currentVideoUnderstandingConfig(): VideoUnderstandingProviderConfig {
  const config = getAiConfig();
  return {
    aiConfigured: config.configured,
    enabled: config.videoRanking,
    nativeModel: env.VIDEO_AI_NATIVE_MODEL,
  };
}

/**
 * Returns null unless AI and semantic ranking are both enabled. When a native
 * model is named, the native adapter is returned (and fails per call with 501);
 * otherwise candidate frames go through the configured vision model.
 */
export function createVideoUnderstandingProvider(
  config: VideoUnderstandingProviderConfig = currentVideoUnderstandingConfig(),
): VideoUnderstandingProvider | null {
  if (!config.aiConfigured || !config.enabled) return null;

  const nativeModel = config.nativeModel?.trim();
  if (nativeModel) {
    return new NativeVideoUnderstandingProvider(nativeModel);
  }
  return new ImageVlmVideoProvider();
}

/**
 * Convenience entry point for the analysis pipeline. On any failure (disabled,
 * gateway error, timeout, invalid output) it returns the original candidates
 * and a null ranking. It never throws.
 */
export async function rankVideoCandidates(
  input: RankVideoCandidatesInput,
  deps: RankVideoCandidatesDeps = {},
): Promise<RankVideoCandidatesResult> {
  const provider =
    'provider' in deps ? (deps.provider ?? null) : createVideoUnderstandingProvider();
  if (!provider) {
    return { candidates: [...input.candidates], ranking: null };
  }

  const selected = selectRankingCandidates(input.candidates, env.VIDEO_AI_MAX_FRAMES);
  if (selected.length === 0) {
    return { candidates: [...input.candidates], ranking: null };
  }

  try {
    const response = await provider.rank({
      candidates: selected,
      previews: input.previews,
      signal: input.signal,
    });
    const merged = mergeRanking(input.candidates, response);
    return {
      candidates: merged.candidates,
      ranking: { model: provider.model, applied: merged.applied },
    };
  } catch (error) {
    logger.warn(
      { model: provider.model, error: sanitizeErrorMessage(error) },
      'video.ai_ranking_failed',
    );
    return { candidates: [...input.candidates], ranking: null };
  }
}
