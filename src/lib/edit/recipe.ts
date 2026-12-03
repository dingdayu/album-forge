import { z } from 'zod';

/**
 * Edit recipe, version 1.
 *
 * The recipe is the canonical contract between the browser preview and the
 * server-side proof/export renderer. It is intentionally framework-free: no
 * storage, no `sharp`, no Next.js imports. Geometry is normalised (0..1) so it
 * is independent of the proxy/original pixel dimensions, and every colour
 * parameter is an explicit number so a renderer never has to guess defaults.
 *
 * This is **v1**. Any incompatible change must bump `schemaVersion` and add a
 * migration; readers reject unknown versions instead of silently coercing.
 */

export const EDIT_RECIPE_SCHEMA_VERSION = 1 as const;

export const LOOK_PRESETS = ['natural', 'warm', 'cool', 'film', 'vivid', 'mono'] as const;
export type LookPreset = (typeof LOOK_PRESETS)[number];

const EPSILON = 1e-9;

const cropSchema = z
  .object({
    // Normalised coordinates relative to the transformed (EXIF-oriented,
    // rotated, flipped) image. Top-left origin.
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1),
  })
  .refine((crop) => crop.x + crop.width <= 1 + EPSILON, {
    message: 'crop x + width must not exceed 1',
    path: ['width'],
  })
  .refine((crop) => crop.y + crop.height <= 1 + EPSILON, {
    message: 'crop y + height must not exceed 1',
    path: ['height'],
  });

const rotationSchema = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);

const lookSchema = z.object({
  preset: z.enum(LOOK_PRESETS).default('natural'),
  /** Exposure in EV, -2..2. */
  exposure: z.number().min(-2).max(2).default(0),
  /** -100..100; negative lowers contrast, positive raises it. */
  contrast: z.number().min(-100).max(100).default(0),
  /** -100..100; -100 renders monochrome. */
  saturation: z.number().min(-100).max(100).default(0),
  /** -100..100; negative is cooler (blue), positive warmer (amber). */
  temperature: z.number().min(-100).max(100).default(0),
  /** -100..100; negative is green, positive is magenta. */
  tint: z.number().min(-100).max(100).default(0),
  /** 0..100; 0 disables sharpening. */
  sharpen: z.number().min(0).max(100).default(0),
});

export type EditCrop = z.infer<typeof cropSchema>;
export type EditLook = z.infer<typeof lookSchema>;
export type EditRotation = z.infer<typeof rotationSchema>;

export const DEFAULT_CROP: EditCrop = { x: 0, y: 0, width: 1, height: 1 };
export const DEFAULT_LOOK: EditLook = {
  preset: 'natural',
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  sharpen: 0,
};

export const editRecipeV1Schema = z.object({
  schemaVersion: z.literal(EDIT_RECIPE_SCHEMA_VERSION),
  crop: cropSchema.default(DEFAULT_CROP),
  rotation: rotationSchema.default(0),
  flipHorizontal: z.boolean().default(false),
  flipVertical: z.boolean().default(false),
  look: lookSchema.default(DEFAULT_LOOK),
});

export type EditRecipeV1 = z.infer<typeof editRecipeV1Schema>;
/** Backwards-friendly alias; the only recipe version is currently v1. */
export type EditRecipe = EditRecipeV1;

/** Numeric look adjustments (everything except the preset name). */
export type LookOffsets = Omit<EditLook, 'preset'>;

/**
 * Preset offsets are deliberately modest and deterministic: they only nudge a
 * picture, never replace the user's explicit values. Explicit values are added
 * to these offsets and then clamped to the schema ranges.
 *
 * `mono` resolves saturation to -100; renderers switch to greyscale there.
 */
export const LOOK_PRESET_OFFSETS: Record<LookPreset, LookOffsets> = {
  natural: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, sharpen: 0 },
  warm: { exposure: 0, contrast: 0, saturation: 4, temperature: 12, tint: 0, sharpen: 0 },
  cool: { exposure: 0, contrast: 0, saturation: 0, temperature: -12, tint: 0, sharpen: 0 },
  film: { exposure: 0, contrast: -6, saturation: 8, temperature: 0, tint: 3, sharpen: 0 },
  vivid: { exposure: 0, contrast: 8, saturation: 12, temperature: 0, tint: 0, sharpen: 0 },
  mono: { exposure: 0, contrast: 0, saturation: -100, temperature: 0, tint: 0, sharpen: 0 },
};

/** A complete v1 recipe with every optional field populated by its default. */
export function defaultEditRecipe(): EditRecipeV1 {
  return editRecipeV1Schema.parse({ schemaVersion: EDIT_RECIPE_SCHEMA_VERSION });
}

/** Parse untrusted input; throws a `ZodError` on any invalid field. */
export function parseEditRecipe(input: unknown): EditRecipeV1 {
  return editRecipeV1Schema.parse(input);
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeCrop(crop: EditCrop): EditCrop {
  const minimum = 1e-6;
  const x = clamp(crop.x, 0, 1 - minimum);
  const y = clamp(crop.y, 0, 1 - minimum);
  const width = clamp(crop.width, minimum, 1 - x);
  const height = clamp(crop.height, minimum, 1 - y);
  return { x, y, width, height };
}

/** Apply a preset's offsets to a look's explicit values and clamp the result. */
export function resolveLook(look: EditLook): EditLook {
  const offsets = LOOK_PRESET_OFFSETS[look.preset];
  return {
    preset: look.preset,
    exposure: clamp(look.exposure + offsets.exposure, -2, 2),
    contrast: clamp(look.contrast + offsets.contrast, -100, 100),
    saturation: clamp(look.saturation + offsets.saturation, -100, 100),
    temperature: clamp(look.temperature + offsets.temperature, -100, 100),
    tint: clamp(look.tint + offsets.tint, -100, 100),
    sharpen: clamp(look.sharpen + offsets.sharpen, 0, 100),
  };
}

/**
 * Fold a recipe's preset into its numeric fields.
 *
 * The result is rendering-ready (`preset` is reset to `natural` so the offsets
 * are not applied twice): calling `normalizeRecipe` again is a no-op. Crop is
 * also defensively clamped to the unit square.
 */
export function normalizeRecipe(recipe: EditRecipeV1): EditRecipeV1 {
  const resolved = resolveLook(recipe.look);
  return {
    schemaVersion: EDIT_RECIPE_SCHEMA_VERSION,
    crop: normalizeCrop(recipe.crop),
    rotation: recipe.rotation,
    flipHorizontal: recipe.flipHorizontal,
    flipVertical: recipe.flipVertical,
    look: {
      preset: 'natural',
      exposure: resolved.exposure,
      contrast: resolved.contrast,
      saturation: resolved.saturation,
      temperature: resolved.temperature,
      tint: resolved.tint,
      sharpen: resolved.sharpen,
    },
  };
}
