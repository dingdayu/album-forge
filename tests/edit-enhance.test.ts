import { describe, expect, it } from 'vitest';

import type { PhotoAnalysis } from '@/lib/ai/schemas';
import { canApplySuggestedCrop, recipeFromAnalysis } from '@/lib/edit/enhance';
import { defaultEditRecipe } from '@/lib/edit/recipe';

const analysis: PhotoAnalysis = {
  scene: 'portrait',
  recommended_look: {
    preset: 'warm',
    exposure: 0.15,
    contrast: 6,
    saturation: 5,
    temperature: 8,
    tint: 0,
    sharpen: 10,
  },
  face_count: 1,
  orientation: 'portrait',
  subject_regions: [{ type: 'person', bbox: [0.2, 0.1, 0.8, 0.9], importance: 0.95 }],
  crop_recommendation: { x: 0.1, y: 0.05, width: 0.8, height: 0.9, aspect_ratio: 0.889 },
  confidence: 0.9,
  reason: 'Keep the face centred and warm the light.',
};

describe('Smart Enhance recipe merge', () => {
  it('always applies the recommended look', () => {
    const recipe = recipeFromAnalysis(null, analysis);
    expect(recipe.look.preset).toBe('warm');
    expect(recipe.look.exposure).toBeCloseTo(0.15);
    expect(recipe.look.sharpen).toBe(10);
  });

  it('applies the suggested crop when rotation and flips are neutral', () => {
    const recipe = recipeFromAnalysis(defaultEditRecipe(), analysis);
    expect(recipe.crop).toEqual({ x: 0.1, y: 0.05, width: 0.8, height: 0.9 });
  });

  it('skips the suggested crop after a quarter turn', () => {
    const base = {
      ...defaultEditRecipe(),
      rotation: 90 as const,
      crop: { x: 0.2, y: 0.2, width: 0.5, height: 0.5 },
    };
    const recipe = recipeFromAnalysis(base, analysis);
    expect(recipe.look.preset).toBe('warm');
    expect(recipe.crop).toEqual(base.crop);
    expect(canApplySuggestedCrop(base)).toBe(false);
  });

  it('skips the suggested crop when a flip is active', () => {
    const base = { ...defaultEditRecipe(), flipHorizontal: true };
    const recipe = recipeFromAnalysis(base, analysis);
    expect(recipe.crop).toEqual(base.crop);
    expect(canApplySuggestedCrop(base)).toBe(false);
  });

  it('keeps no crop when the analysis has no crop suggestion', () => {
    const recipe = recipeFromAnalysis(defaultEditRecipe(), {
      ...analysis,
      crop_recommendation: null,
    });
    expect(recipe.crop).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});
