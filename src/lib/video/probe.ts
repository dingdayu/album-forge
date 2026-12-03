import 'server-only';

import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import ffmpegPath from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';

import { env } from '@/lib/config/env';

import { AppError } from '@/lib/errors';

export const FFMPEG_PATH = env.FFMPEG_PATH?.trim() || (ffmpegPath as unknown as string);
export const FFPROBE_PATH = env.FFPROBE_PATH?.trim() || ffprobeStatic.path;

export interface VideoProbe {
  durationMs: number;
  widthPx: number | null;
  heightPx: number | null;
  fps: number | null;
  codec: string | null;
  rotation: number;
  hasAudio: boolean;
  container: string | null;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  tags?: { rotate?: string };
  side_data_list?: Array<{ rotation?: number }>;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: { duration?: string; format_name?: string };
}

export function execFileBuffer(
  command: string,
  args: readonly string[],
  timeoutMs = 60_000,
): Promise<{ stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new AppError(504, 'video_probe_timeout', 'video probing timed out'));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(
          new AppError(422, 'video_probe_failed', 'the video could not be read', {
            code,
            stderr: Buffer.concat(stderr).toString('utf8').slice(-2000),
          }),
        );
        return;
      }
      resolve({ stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr).toString('utf8') });
    });
  });
}

function parseRate(value: string | undefined): number | null {
  if (!value) return null;
  const parts = value.split('/').map(Number);
  const numerator = parts[0] ?? 0;
  const denominator = parts[1] ?? 0;
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }
  return numerator / denominator;
}

export async function probeVideoFile(filePath: string): Promise<VideoProbe> {
  const { stdout } = await execFileBuffer(FFPROBE_PATH, [
    '-v',
    'error',
    '-show_format',
    '-show_streams',
    '-of',
    'json',
    filePath,
  ]);
  let parsed: FfprobeOutput;
  try {
    parsed = JSON.parse(stdout.toString('utf8')) as FfprobeOutput;
  } catch {
    throw new AppError(422, 'video_probe_failed', 'ffprobe returned invalid metadata');
  }
  const streams = parsed.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === 'video');
  if (!video) {
    throw new AppError(415, 'not_a_video', 'the file has no video stream');
  }
  const durationSeconds = Number(parsed.format?.duration ?? video.duration ?? 0);
  const rotationValue =
    video.side_data_list?.find((item) => typeof item.rotation === 'number')?.rotation ??
    Number(video.tags?.rotate ?? 0);
  const rotation = Number.isFinite(rotationValue)
    ? ((Math.round(rotationValue) % 360) + 360) % 360
    : 0;
  const fps = parseRate(video.avg_frame_rate) ?? parseRate(video.r_frame_rate);

  return {
    durationMs: Number.isFinite(durationSeconds)
      ? Math.max(0, Math.round(durationSeconds * 1000))
      : 0,
    widthPx: video.width && video.width > 0 ? video.width : null,
    heightPx: video.height && video.height > 0 ? video.height : null,
    fps: fps && fps > 0 ? Math.round(fps * 1000) / 1000 : null,
    codec: video.codec_name ?? null,
    rotation,
    hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
    container: parsed.format?.format_name ?? null,
  };
}

/**
 * ffmpeg decoding needs a file path. v1 materialises the object in a temp file;
 * local storage can be optimised to pass the path directly later.
 */
export async function withVideoBytesTempFile<T>(
  bytes: Uint8Array,
  work: (filePath: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'albumforge-video-'));
  const filePath = path.join(dir, 'source');
  try {
    await writeFile(filePath, bytes);
    return await work(filePath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function runFfmpegBuffer(
  args: readonly string[],
  timeoutMs = 120_000,
): Promise<{ stdout: Buffer; stderr: string }> {
  return execFileBuffer(FFMPEG_PATH, args, timeoutMs);
}

export async function extractFrameJpeg(
  filePath: string,
  timestampMs: number,
  options: { maxDimension?: number; quality?: number } = {},
): Promise<Buffer> {
  const seconds = Math.max(0, timestampMs / 1000);
  const args = ['-v', 'error', '-ss', seconds.toFixed(3), '-i', filePath, '-frames:v', '1'];
  if (options.maxDimension) {
    args.push(
      '-vf',
      `scale='min(${options.maxDimension},iw)':'min(${options.maxDimension},ih)':force_original_aspect_ratio=decrease`,
    );
  }
  args.push('-q:v', String(options.quality ?? 3), '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1');
  const { stdout } = await execFileBuffer(FFMPEG_PATH, args, 60_000);
  if (stdout.length === 0) {
    throw new AppError(422, 'video_frame_failed', 'a video frame could not be extracted');
  }
  return stdout;
}

export async function makePosterJpeg(filePath: string, durationMs: number): Promise<Buffer> {
  const timestamp = Math.min(1500, Math.max(0, durationMs * 0.1));
  return extractFrameJpeg(filePath, timestamp, { maxDimension: 1280, quality: 3 });
}
