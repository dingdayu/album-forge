import 'server-only';

import { AppError } from '@/lib/errors';

import { runFfmpegBuffer } from './probe';
import type { VideoMotionPeak } from './types';

/**
 * Motion scoring for video candidates. Frames are decoded by ffmpeg to a tiny
 * 64x64 grayscale stream (4 fps) and compared pairwise. This is intentionally
 * cheap and deterministic: it only highlights large changes, it never drives
 * decisions on its own, and every failure degrades to "no motion data".
 */

export const MOTION_FPS = 4;
export const MOTION_FRAME_DIMENSION = 64;
const MOTION_FRAME_BYTES = MOTION_FRAME_DIMENSION * MOTION_FRAME_DIMENSION;
/** ~5 minutes at 4 fps; bounds both ffmpeg output and decoder memory. */
const MAX_MOTION_FRAMES = 1200;
const MAX_MOTION_PEAKS = 24;
const MIN_MOTION_ENERGY = 0.02;
const MOTION_TIMEOUT_MS = 10 * 60_000;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Pure peak detector over already-decoded grayscale frames.
 *
 * Energy is the mean absolute per-pixel difference between consecutive frames,
 * normalized to 0..1. A peak must exceed mean + 0.8 * standard deviation and a
 * small absolute floor, which suppresses static shots and gentle motion.
 */
export function motionPeaksFromFrames(
  frames: readonly Uint8Array[],
  fps: number,
): VideoMotionPeak[] {
  if (frames.length < 2) return [];
  const rate = Number.isFinite(fps) && fps > 0 ? fps : MOTION_FPS;

  const energies: VideoMotionPeak[] = [];
  for (let index = 1; index < frames.length; index += 1) {
    const previous = frames[index - 1];
    const current = frames[index];
    if (!previous || !current) continue;

    const length = Math.min(previous.length, current.length);
    if (length === 0) continue;

    let difference = 0;
    for (let offset = 0; offset < length; offset += 1) {
      difference += Math.abs((current[offset] ?? 0) - (previous[offset] ?? 0));
    }

    energies.push({
      timestampMs: Math.round((index / rate) * 1000),
      energy: difference / length / 255,
    });
  }

  if (energies.length === 0) return [];

  const mean = energies.reduce((sum, point) => sum + point.energy, 0) / energies.length;
  const variance =
    energies.reduce((sum, point) => sum + (point.energy - mean) ** 2, 0) / energies.length;
  const threshold = mean + Math.sqrt(variance) * 0.8;

  return energies
    .filter((point) => point.energy > threshold && point.energy > MIN_MOTION_ENERGY)
    .toSorted((left, right) => right.energy - left.energy)
    .slice(0, MAX_MOTION_PEAKS)
    .toSorted((left, right) => left.timestampMs - right.timestampMs)
    .map((point) => ({
      timestampMs: point.timestampMs,
      energy: round3(clamp(point.energy, 0, 1)),
    }));
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new AppError(499, 'video_analysis_cancelled', 'motion analysis was cancelled');
  }
}

async function raceWithAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  throwIfAborted(signal);
  let listener: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    listener = () =>
      reject(new AppError(499, 'video_analysis_cancelled', 'motion analysis was cancelled'));
    signal.addEventListener('abort', listener, { once: true });
  });

  try {
    return await Promise.race([work, aborted]);
  } finally {
    if (listener) signal.removeEventListener('abort', listener);
  }
}

/**
 * Decode a video's motion signal and return notable peaks. Returns [] for any
 * read, decode, timeout or cancellation failure so analysis can continue.
 */
export async function decodeMotionPeaks(
  filePath: string,
  signal: AbortSignal,
): Promise<VideoMotionPeak[]> {
  if (signal.aborted) return [];

  try {
    const work = runFfmpegBuffer(
      [
        '-v',
        'error',
        '-i',
        filePath,
        '-vf',
        'fps=4,scale=64:64:force_original_aspect_ratio=decrease,pad=64:64:(ow-iw)/2:(oh-ih)/2,format=gray',
        '-frames:v',
        String(MAX_MOTION_FRAMES),
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      MOTION_TIMEOUT_MS,
    );

    const { stdout } = await raceWithAbort(work, signal);
    if (signal.aborted) return [];

    const frameCount = Math.min(Math.floor(stdout.length / MOTION_FRAME_BYTES), MAX_MOTION_FRAMES);
    if (frameCount < 2) return [];

    const frames: Uint8Array[] = [];
    for (let index = 0; index < frameCount; index += 1) {
      const start = index * MOTION_FRAME_BYTES;
      frames.push(stdout.subarray(start, start + MOTION_FRAME_BYTES));
    }

    return motionPeaksFromFrames(frames, MOTION_FPS);
  } catch {
    return [];
  }
}
