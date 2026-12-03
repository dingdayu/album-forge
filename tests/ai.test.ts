import { describe, expect, it } from 'vitest';

import { getAiStatus } from '@/lib/ai/status';
import { photoAnalysisSchema } from '@/lib/ai/schemas';

const valid = {
  scene: 'landscape',
  recommended_look: {
    preset: 'vivid',
    exposure: 0.1,
    contrast: 8,
    saturation: 12,
    temperature: 2,
    tint: 0,
    sharpen: 15,
  },
  face_count: 0,
  orientation: 'landscape',
  subject_regions: [{ type: 'person', bbox: [0.2, 0.1, 0.65, 0.9], importance: 0.95 }],
  crop_recommendation: {
    x: 0.08,
    y: 0,
    width: 0.84,
    height: 1,
    aspect_ratio: 1.26,
  },
  confidence: 0.91,
  reason: 'Preserve the centred subject.',
};

describe('photo analysis contract', () => {
  it('accepts a valid normalized analysis', () => {
    const parsed = photoAnalysisSchema.parse(valid);
    expect(parsed.crop_recommendation?.width).toBe(0.84);
    expect(parsed.subject_regions[0]?.bbox).toEqual([0.2, 0.1, 0.65, 0.9]);
  });

  it('rejects a crop outside the image', () => {
    const result = photoAnalysisSchema.safeParse({
      ...valid,
      crop_recommendation: { x: 0.8, y: 0, width: 0.5, height: 0.5 },
    });
    expect(result.success).toBe(false);
  });

  it('rejects an inverted subject box', () => {
    const result = photoAnalysisSchema.safeParse({
      ...valid,
      subject_regions: [{ type: 'person', bbox: [0.8, 0.1, 0.2, 0.9], importance: 0.9 }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects confidence outside 0..1', () => {
    expect(photoAnalysisSchema.safeParse({ ...valid, confidence: 1.2 }).success).toBe(false);
  });

  it('rejects an unknown scene or look preset', () => {
    expect(photoAnalysisSchema.safeParse({ ...valid, scene: 'space' }).success).toBe(false);
    expect(
      photoAnalysisSchema.safeParse({
        ...valid,
        recommended_look: { ...valid.recommended_look, preset: 'neon' },
      }).success,
    ).toBe(false);
  });

  it('rejects out-of-range look adjustments and negative face counts', () => {
    expect(
      photoAnalysisSchema.safeParse({
        ...valid,
        recommended_look: { ...valid.recommended_look, exposure: 3 },
      }).success,
    ).toBe(false);
    expect(photoAnalysisSchema.safeParse({ ...valid, face_count: -1 }).success).toBe(false);
  });
});

describe('AI status', () => {
  it('reports configuration without secrets', () => {
    const status = getAiStatus();
    expect(status.configured).toBe(false);
    expect(status.baseUrlHost).toBeNull();
    expect(status.mastraAgents).toContain('photo-analyst');
    expect(JSON.stringify(status)).not.toContain('test-key');
  });
});
