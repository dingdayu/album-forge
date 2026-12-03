import { z } from 'zod';

import { LOOK_PRESETS } from '@/lib/edit/recipe';
import { isValidNormalizedCrop } from '@/lib/print/units';

const coordinate = z.number().finite().min(0).max(1);

const bboxSchema = z
  .tuple([coordinate, coordinate, coordinate, coordinate])
  .refine(([x1, y1, x2, y2]) => x1 < x2 && y1 < y2, {
    message: 'bbox must be [left, top, right, bottom] with positive area',
  });

const subjectRegionSchema = z.object({
  type: z.string().min(1).max(60),
  bbox: bboxSchema,
  importance: z.number().min(0).max(1),
});

export const SCENE_VALUES = [
  'portrait',
  'people',
  'landscape',
  'nature',
  'city',
  'indoor',
  'food',
  'pet',
  'event',
  'night',
  'other',
] as const;

export const sceneSchema = z.enum(SCENE_VALUES);

export const recommendedLookSchema = z.object({
  preset: z.enum(LOOK_PRESETS),
  exposure: z.number().min(-2).max(2),
  contrast: z.number().min(-100).max(100),
  saturation: z.number().min(-100).max(100),
  temperature: z.number().min(-100).max(100),
  tint: z.number().min(-100).max(100),
  sharpen: z.number().min(0).max(100),
});

const cropRecommendationSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().finite(),
    height: z.number().finite(),
    aspect_ratio: z.number().positive().nullable().optional(),
  })
  .refine((crop) => isValidNormalizedCrop(crop.x, crop.y, crop.width, crop.height), {
    message: 'crop must be normalized, positive, and inside the original image',
  });

/**
 * Structured contract for photo understanding + crop guidance. Coordinates are
 * normalized against the original image with a top-left origin. The AI never
 * applies a crop; it returns a recommendation that deterministic geometry and
 * the user can accept or adjust.
 */
export const photoAnalysisSchema = z.object({
  scene: sceneSchema,
  recommended_look: recommendedLookSchema,
  face_count: z.number().int().min(0).max(50).default(0),
  orientation: z.enum(['landscape', 'portrait', 'square']),
  subject_regions: z.array(subjectRegionSchema).max(30),
  crop_recommendation: cropRecommendationSchema.nullable(),
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1).max(1200),
});

export type PhotoAnalysis = z.infer<typeof photoAnalysisSchema>;
