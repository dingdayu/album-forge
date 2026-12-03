import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { buildCandidateDrafts, scoreFrame, staleCandidateKeys } from '@/lib/video/analyze';
import type { VideoCandidate, VideoScene } from '@/lib/video/types';

function scene(index: number, startMs: number, endMs: number): VideoScene {
  return { index, startMs, endMs, score: 1, keyframeMs: startMs };
}

function candidate(id: string): VideoCandidate {
  return {
    id,
    sceneIndex: 0,
    timestampMs: Number(id),
    score: 1,
    reasons: ['sharp'],
    widthPx: 1280,
    heightPx: 720,
    thumbnailUrl: `/api/v1/videos/v/candidates/${id}`,
  };
}

function rawImage(fill: (x: number, y: number) => [number, number, number]): Promise<Buffer> {
  const width = 320;
  const height = 180;
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue] = fill(x, y);
      const offset = (y * width + x) * 3;
      data[offset] = red;
      data[offset + 1] = green;
      data[offset + 2] = blue;
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 92 })
    .toBuffer();
}

describe('video candidate drafts', () => {
  it('takes one frame from the middle of a short scene', () => {
    expect(buildCandidateDrafts([scene(0, 1000, 3000)])).toEqual([
      { sceneIndex: 0, timestampMs: 2000 },
    ]);
  });

  it('takes two frames from a long scene at 32% and 68%', () => {
    const drafts = buildCandidateDrafts([scene(2, 2000, 6000)]);
    expect(drafts.map((draft) => draft.timestampMs)).toEqual([3280, 4720]);
    expect(drafts.every((draft) => draft.sceneIndex === 2)).toBe(true);
  });

  it('keeps candidates chronological across scenes', () => {
    const drafts = buildCandidateDrafts([
      scene(0, 0, 1000),
      scene(1, 1000, 5000),
      scene(2, 5000, 6200),
    ]);
    expect(drafts.map((draft) => draft.timestampMs)).toEqual([500, 2280, 3720, 5600]);
  });

  it('caps candidate extraction at sixty frames', () => {
    const scenes = Array.from({ length: 40 }, (_, index) =>
      scene(index, index * 3000, (index + 1) * 3000),
    );
    const drafts = buildCandidateDrafts(scenes);
    expect(drafts).toHaveLength(60);
    expect(drafts.at(-1)?.sceneIndex).toBe(29);
  });
});

describe('stale candidate cleanup', () => {
  it('returns keys that are no longer part of the new analysis', () => {
    const keys = staleCandidateKeys(
      'video-1',
      [candidate('1000'), candidate('3000')],
      [candidate('1000'), candidate('5000')],
    );
    expect(keys).toEqual(['videos/video-1/candidates/3000.jpg']);
  });

  it('keeps candidate keys that are still present', () => {
    expect(staleCandidateKeys('video-1', [candidate('1000')], [candidate('1000')])).toEqual([]);
  });

  it('handles a first analysis without candidates', () => {
    expect(staleCandidateKeys('video-1', [], [candidate('1000')])).toEqual([]);
  });
});

describe('video frame scoring', () => {
  it('prefers a sharp, colourful frame over a flat one', async () => {
    const patterned = await rawImage((x, y) =>
      (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0 ? [240, 40, 40] : [30, 60, 220],
    );
    const flat = await rawImage(() => [128, 128, 128]);

    const sharpResult = await scoreFrame(patterned);
    const flatResult = await scoreFrame(flat);

    expect(sharpResult.score).toBeGreaterThan(flatResult.score);
    expect(sharpResult.reasons).toContain('sharp');
    expect(sharpResult.reasons).toContain('colourful');
    expect(flatResult.reasons).toContain('well exposed');
    expect(flatResult.reasons).not.toContain('sharp');
  });

  it('rounds scores to three decimals and always explains them', async () => {
    const dark = await rawImage(() => [8, 8, 8]);
    const result = await scoreFrame(dark);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(1);
    expect(result.score).toBe(Math.round(result.score * 1000) / 1000);
    expect(result.reasons.length).toBeGreaterThan(0);
  });
});
