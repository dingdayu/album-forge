import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  extractFrameJpeg,
  FFMPEG_PATH,
  FFPROBE_PATH,
  makePosterJpeg,
  probeVideoFile,
  runFfmpegBuffer,
  withVideoBytesTempFile,
} from '@/lib/video/probe';

const hasBinaries = existsSync(FFMPEG_PATH) && existsSync(FFPROBE_PATH);

let directory = '';
let videoPath = '';

beforeAll(async () => {
  if (!hasBinaries) return;
  directory = await mkdtemp(join(tmpdir(), 'albumforge-video-'));
  videoPath = join(directory, 'probe.mp4');
  await runFfmpegBuffer([
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=320x240:rate=15',
    '-t',
    '1',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    videoPath,
  ]);
}, 60_000);

afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

describe.skipIf(!hasBinaries)('video probing', () => {
  it('reads container, stream and duration metadata', async () => {
    const probe = await probeVideoFile(videoPath);
    expect(probe.widthPx).toBe(320);
    expect(probe.heightPx).toBe(240);
    expect(probe.codec).toBe('h264');
    expect(probe.fps).toBe(15);
    expect(probe.hasAudio).toBe(false);
    expect(probe.rotation).toBe(0);
    expect(probe.container).toContain('mp4');
    expect(probe.durationMs).toBeGreaterThanOrEqual(900);
    expect(probe.durationMs).toBeLessThanOrEqual(1300);
  }, 30_000);

  it('rejects a file that is not readable as video', async () => {
    const textPath = join(directory, 'not-video.mp4');
    await writeFile(textPath, 'not a video');
    await expect(probeVideoFile(textPath)).rejects.toMatchObject({ statusCode: 422 });
  }, 30_000);

  it('extracts a frame at the original resolution', async () => {
    const frame = await extractFrameJpeg(videoPath, 500);
    const metadata = await sharp(frame).metadata();
    expect(metadata.format).toBe('jpeg');
    expect(metadata.width).toBe(320);
    expect(metadata.height).toBe(240);
  }, 30_000);

  it('downscales a poster without changing its aspect ratio', async () => {
    const poster = await makePosterJpeg(videoPath, 1000);
    const metadata = await sharp(poster).metadata();
    expect(metadata.width).toBe(320);
    expect(metadata.height).toBe(240);
  }, 30_000);

  it('materialises bytes in a temp file and removes it afterwards', async () => {
    const bytes = await readFile(videoPath);
    let tempPath = '';
    await withVideoBytesTempFile(bytes, async (path) => {
      tempPath = path;
      expect(existsSync(path)).toBe(true);
      const copy = await readFile(path);
      expect(copy.equals(bytes)).toBe(true);
    });
    expect(existsSync(tempPath)).toBe(false);
  }, 30_000);
});
