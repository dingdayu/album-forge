import { describe, expect, it } from 'vitest';

import {
  STORY_LAYOUTS,
  contactCaptionRects,
  contactFrameRects,
  storyFrames,
  storyTexts,
} from '@/features/videos/story-layout';

const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];

describe('video story layouts', () => {
  it('creates the expected frame counts', () => {
    expect(storyFrames('two', ids)).toHaveLength(2);
    expect(storyFrames('four', ids)).toHaveLength(4);
    expect(storyFrames('six', ids)).toHaveLength(6);
    expect(storyFrames('nine', ids)).toHaveLength(9);
    expect(storyFrames('hero', ids)).toHaveLength(5);
    expect(storyFrames('contact', ids)).toHaveLength(9);
  });

  it('keeps every frame inside the normalized page', () => {
    for (const layout of STORY_LAYOUTS) {
      for (const frame of storyFrames(layout, ids)) {
        expect(frame.x).toBeGreaterThanOrEqual(0);
        expect(frame.y).toBeGreaterThanOrEqual(0);
        expect(frame.x + frame.width).toBeLessThanOrEqual(1.000001);
        expect(frame.y + frame.height).toBeLessThanOrEqual(1.000001);
        expect(frame.width).toBeGreaterThan(0);
        expect(frame.height).toBeGreaterThan(0);
      }
    }
  });

  it('requires at least two selected frames', () => {
    expect(storyFrames('four', ['a'])).toEqual([]);
    expect(storyFrames('four', [])).toEqual([]);
    expect(storyFrames('contact', ['a'])).toEqual([]);
  });

  it('assigns frames chronologically and ignores surplus assets', () => {
    const frames = storyFrames('two', ids);
    expect(frames.map((frame) => frame.assetId)).toEqual(['a', 'b']);
  });

  it('uses one hero frame and a strip for the hero layout', () => {
    const frames = storyFrames('hero', ids);
    expect(frames[0]?.width).toBeGreaterThan(0.9);
    expect(frames.slice(1).every((frame) => frame.width < 0.3)).toBe(true);
  });
});

describe('contact sheet layout', () => {
  it('places nine photos on a 3x3 grid with a caption band', () => {
    const frames = storyFrames('contact', ids);
    const rects = contactFrameRects(ids.length);
    expect(frames.map((frame) => frame.assetId)).toEqual(ids);
    expect(rects).toHaveLength(9);

    expect(frames.every((frame) => frame.fit === 'contain')).toBe(true);

    const columns = new Set(frames.map((frame) => frame.x.toFixed(6)));
    const rows = new Set(frames.map((frame) => frame.y.toFixed(6)));
    expect(columns.size).toBe(3);
    expect(rows.size).toBe(3);

    const cellHeight = (1 - 0.115 - 0.04 - 0.02 * 2) / 3;
    for (const frame of frames) {
      expect(frame.height).toBeCloseTo(cellHeight * 0.78, 6);
      expect(frame.x).toBeGreaterThanOrEqual(0);
      expect(frame.y).toBeGreaterThanOrEqual(0);
      expect(frame.x + frame.width).toBeLessThanOrEqual(1.000001);
      expect(frame.y + frame.height).toBeLessThanOrEqual(1.000001);
    }
  });

  it('adds an optional Smiley Sans title above the grid', () => {
    const candidates = [{ timestampMs: 1_000 }, { timestampMs: 2_000 }];
    const texts = storyTexts('contact', candidates, { title: 'Summer 2026' });
    expect(texts).toHaveLength(3);
    expect(texts[0]).toMatchObject({ kind: 'title', content: 'Summer 2026' });
    expect(texts[0]?.typography).toMatchObject({
      fontFamily: expect.stringContaining('Smiley Sans'),
    });
    expect(texts[1]?.kind).toBe('caption');
    expect(texts[1]?.positionY).toBeGreaterThan(0.115);
  });

  it('uses the bundled brush-handwriting face for timestamps', () => {
    const texts = storyTexts('contact', [{ timestampMs: 1_000 }, { timestampMs: 2_000 }]);
    expect(texts[0]?.typography).toMatchObject({
      fontFamily: expect.stringContaining('Ma Shan Zheng'),
    });
  });

  it('creates one timestamp caption per selected candidate, in order', () => {
    const candidates = [{ timestampMs: 125_000 }, { timestampMs: 5_000 }, { timestampMs: 65_000 }];
    const texts = storyTexts('contact', candidates);
    expect(texts).toHaveLength(3);
    expect(texts.map((text) => text.content)).toEqual(['00:05', '01:05', '02:05']);
    expect(texts.map((text) => text.kind)).toEqual(['caption', 'caption', 'caption']);
  });

  it('places captions under their photos with centered typography', () => {
    const candidates = ids.map((_, index) => ({ timestampMs: index * 60_000 }));
    const frames = storyFrames('contact', ids);
    const captionRects = contactCaptionRects(ids.length);
    const texts = storyTexts('contact', candidates);

    expect(texts).toHaveLength(9);
    for (const [index, text] of texts.entries()) {
      const frame = frames[index]!;
      const rect = captionRects[index]!;
      expect(text.positionX).toBeCloseTo(frame.x, 6);
      expect(text.positionY).toBeCloseTo(rect.y, 6);
      expect(text.positionY!).toBeGreaterThan(frame.y + frame.height);
      expect(text.width).toBeCloseTo(frame.width, 6);
      expect(text.height).toBeCloseTo(rect.height, 6);
      expect(text.alignment).toBe('center');
      expect(text.typography).toMatchObject({
        fontSizeMm: 4,
        color: '#5b4a3a',
        fontFamily: 'Ma Shan Zheng, LXGW WenKai, Kaiti SC, serif',
        lineHeight: 1.2,
      });
    }
  });

  it('keeps caption boxes inside the normalized page', () => {
    for (const rect of contactCaptionRects(9)) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(1.000001);
      expect(rect.y + rect.height).toBeLessThanOrEqual(1.000001);
    }
  });

  it('returns no texts for the other layouts', () => {
    const candidates = ids.map((_, index) => ({ timestampMs: index * 1_000 }));
    for (const layout of STORY_LAYOUTS) {
      if (layout === 'contact') continue;
      expect(storyTexts(layout, candidates)).toEqual([]);
    }
  });

  it('needs at least two candidates for captions', () => {
    expect(storyTexts('contact', [{ timestampMs: 1_000 }])).toEqual([]);
    expect(storyTexts('contact', [])).toEqual([]);
  });
});
