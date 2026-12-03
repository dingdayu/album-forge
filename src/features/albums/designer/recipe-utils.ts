import { editRecipeV1Schema, type EditRecipeV1 } from '@/lib/edit/recipe';

/** Parse an unknown frame.recipe payload without throwing in the UI. */
export function readFrameRecipe(value: unknown): EditRecipeV1 | null {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = editRecipeV1Schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function isNeutralLook(look: EditRecipeV1['look']): boolean {
  return (
    look.preset === 'natural' &&
    look.exposure === 0 &&
    look.contrast === 0 &&
    look.saturation === 0 &&
    look.temperature === 0 &&
    look.tint === 0 &&
    look.sharpen === 0
  );
}

export function isNeutralRecipe(recipe: EditRecipeV1): boolean {
  return (
    recipe.crop.x === 0 &&
    recipe.crop.y === 0 &&
    recipe.crop.width === 1 &&
    recipe.crop.height === 1 &&
    recipe.rotation === 0 &&
    !recipe.flipHorizontal &&
    !recipe.flipVertical &&
    isNeutralLook(recipe.look)
  );
}
