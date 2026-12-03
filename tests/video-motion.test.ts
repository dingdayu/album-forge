import { describe, expect, it } from 'vitest';

import { decodeMotionPeaks, motionPeaksFromFrames } from '@/lib/video/motion';

const FRAME_BYTES = 64 * 64;

function frame(value: number): Uint8Array {
  return new Uint8Array(FRAME_BYTES).fill(value);
}

describe('motion peak detection', () => {
  it('returns no peaks for static frames', () => {
    expect(motionPeaksFromFrames([frame(0), frame(0), frame(0)], 4)).toEqual([]);
    expect(motionPeaksFromFrames([frame(128), frame(128), frame(128)], 4)).toEqual([]);
  });

  it('finds a peak at the transition into a bright frame', () => {
    const peaks = motionPeaksFromFrames([frame(0), frame(0), frame(255), frame(255)], 4);

    expect(peaks).toHaveLength(1);
    expect(peaks[0]?.timestampMs).toBe(500);
    expect(peaks[0]?.energy).toBe(1);
  });

  it('normalizes energy to 0..1 and rounds to three decimals', () => {
    const peaks = motionPeaksFromFrames([frame(10), frame(74), frame(74)], 4);

    expect(peaks).toHaveLength(1);
    const energy = peaks[0]?.energy ?? -1;
    expect(energy).toBeGreaterThan(0);
    expect(energy).toBeLessThanOrEqual(1);
    expect(energy).toBe(Math.round(energy * 1000) / 1000);
  });

  it('returns chronologically ordered peaks for multiple transitions', () => {
    const peaks = motionPeaksFromFrames(
      [frame(0), frame(0), frame(255), frame(255), frame(0), frame(0)],
      4,
    );

    expect(peaks.map((peak) => peak.timestampMs)).toEqual([500, 1000]);
  });

  it('honours the supplied frame rate for timestamps', () => {
    const peaks = motionPeaksFromFrames([frame(0), frame(0), frame(255), frame(255)], 2);
    expect(peaks[0]?.timestampMs).toBe(1000);
  });

  it('handles empty and short inputs', () => {
    expect(motionPeaksFromFrames([], 4)).toEqual([]);
    expect(motionPeaksFromFrames([frame(0)], 4)).toEqual([]);
    expect(motionPeaksFromFrames([frame(0), frame(0)], 4)).toEqual([]);
  });

  it('caps the number of returned peaks', () => {
    const frames: Uint8Array[] = [frame(0)];
    for (let index = 0; index < 60; index += 1) {
      frames.push(frame(index % 2 === 0 ? 255 : 0), frame(128));
    }
    const peaks = motionPeaksFromFrames(frames, 4);
    expect(peaks.length).toBeLessThanOrEqual(24);
    expect(peaks.every((peak) => peak.energy >= 0 && peak.energy <= 1)).toBe(true);
  });
});

describe('decodeMotionPeaks fail-open behaviour', () => {
  it('returns an empty list when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(decodeMotionPeaks('/does/not/exist.mp4', controller.signal)).resolves.toEqual([]);
  });

  it('returns an empty list for an unreadable file', async () => {
    await expect(
      decodeMotionPeaks('/does/not/exist.mp4', new AbortController().signal),
    ).resolves.toEqual([]);
  }, 15_000);
});
