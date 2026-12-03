import type { PhotoAnalysis } from '@/lib/ai/schemas';

import { defaultEditRecipe, type EditRecipeV1 } from './recipe';

/** A suggested crop is only safe while the image has no rotation or flips. */
export function canApplySuggestedCrop(recipe: EditRecipeV1): boolean {
  return recipe.rotation === 0 && !recipe.flipHorizontal && !recipe.flipVertical;
}

/**
 * Fold a Smart Enhance recommendation into a frame recipe.
 *
 * The look is always applied. The crop is applied only when the current recipe
 * has no rotation/flip, because the analysis crop is expressed against the
 * original upright image. Existing rotation/flip is never silently discarded.
 */
export function recipeFromAnalysis(
  current: EditRecipeV1 | null,
  analysis: PhotoAnalysis,
): EditRecipeV1 {
  const base = current ?? defaultEditRecipe();
  const crop = analysis.crop_recommendation;
  const applyCrop = canApplySuggestedCrop(base) && crop !== null;
  return {
    ...base,
    look: { ...analysis.recommended_look },
    ...(applyCrop
      ? {
          crop: {
            x: crop.x,
            y: crop.y,
            width: crop.width,
            height: crop.height,
          },
        }
      : {}),
  };
}
