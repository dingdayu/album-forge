import { z } from 'zod';

import type { AlbumOrientation, TemplateCategory } from '@/lib/albums/types';
import { editRecipeV1Schema } from '@/lib/edit/recipe';

/**
 * Request validation for the album and template APIs.
 *
 * The helpers at the bottom (`frameBoundsError`, `assertFrameBounds`,
 * `validateFrames`) are pure geometry checks shared by Zod and by tests. They
 * mirror the database CHECK constraints on photo_frames.
 */

export const MAX_FRAMES = 200;
export const MAX_TEXTS = 200;
export const FRAME_BOUNDS_TOLERANCE = 1e-6;

/** Physical millimetres: positive and sane for a printed album page. */
const millimetresSchema = z.number().positive().max(2000);
const paddingSchema = z.number().min(0).max(50);

const slugSchema = z.string().trim().min(1).max(100);
const nameSchema = z.string().trim().min(1).max(160);
const descriptionSchema = z.string().trim().max(2000);

export const albumStatusSchema = z.enum(['draft', 'ready', 'printed', 'archived']);
export const albumOrientationSchema = z.enum(['portrait', 'landscape']);
export const templateCategorySchema = z.enum(['grid', 'mixed', 'feature', 'freeform', 'blank']);
export const textKindSchema = z.enum(['caption', 'date', 'title', 'description', 'free']);
export const textAlignmentSchema = z.enum(['left', 'center', 'right']);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

// --------------------------------------------------------------------------
// Geometry
// --------------------------------------------------------------------------

export interface FrameGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Return a human-readable reason when a frame is not a positive rectangle
 * inside the normalized page, or null when it is valid.
 */
export function frameBoundsError(frame: FrameGeometry): string | null {
  const values = [frame.x, frame.y, frame.width, frame.height];
  if (!values.every(Number.isFinite)) {
    return 'frame geometry must be finite numbers';
  }
  if (frame.width <= 0 || frame.height <= 0) {
    return 'frame width and height must be positive';
  }
  if (frame.x < -FRAME_BOUNDS_TOLERANCE || frame.y < -FRAME_BOUNDS_TOLERANCE) {
    return 'frame origin must be inside the page';
  }
  if (frame.x + frame.width > 1 + FRAME_BOUNDS_TOLERANCE) {
    return 'frame exceeds the page width';
  }
  if (frame.y + frame.height > 1 + FRAME_BOUNDS_TOLERANCE) {
    return 'frame exceeds the page height';
  }
  return null;
}

export function assertFrameBounds(frame: FrameGeometry): void {
  const error = frameBoundsError(frame);
  if (error !== null) {
    throw new Error(error);
  }
}

export function validateFrames(frames: readonly FrameGeometry[]): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  frames.forEach((frame, index) => {
    const error = frameBoundsError(frame);
    if (error !== null) {
      errors.push(`frame ${index}: ${error}`);
    }
  });
  return { valid: errors.length === 0, errors };
}

// --------------------------------------------------------------------------
// Frames and texts
// --------------------------------------------------------------------------

export const frameInputSchema = z
  .object({
    id: z.uuid().optional(),
    assetId: z.uuid().nullable().optional(),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().positive().max(1),
    height: z.number().positive().max(1),
    photoWidthMm: millimetresSchema.nullable().optional(),
    photoHeightMm: millimetresSchema.nullable().optional(),
    paddingMm: paddingSchema.optional(),
    fit: z.enum(['cover', 'contain']).optional(),
    border: z.unknown().nullable().optional(),
    background: z.unknown().nullable().optional(),
    recipe: editRecipeV1Schema.nullable().optional(),
    zIndex: z.number().int().min(0).max(100_000).optional(),
    locked: z.boolean().optional(),
  })
  .superRefine((frame, context) => {
    const error = frameBoundsError(frame);
    if (error !== null) {
      context.addIssue({ code: 'custom', message: error, path: ['width'] });
    }
  });

export const textInputSchema = z.object({
  id: z.uuid().optional(),
  kind: textKindSchema,
  content: z.string().max(5000),
  positionX: z.number().min(0).max(1).nullable().optional(),
  positionY: z.number().min(0).max(1).nullable().optional(),
  width: z.number().positive().max(1).nullable().optional(),
  height: z.number().positive().max(1).nullable().optional(),
  alignment: textAlignmentSchema.optional(),
  typography: z.unknown().nullable().optional(),
});

// --------------------------------------------------------------------------
// Albums
// --------------------------------------------------------------------------

export const albumCreateSchema = z.object({
  name: nameSchema,
  description: descriptionSchema.optional(),
  orientation: albumOrientationSchema.optional(),
  pageWidthMm: millimetresSchema.optional(),
  pageHeightMm: millimetresSchema.optional(),
  dpi: z.number().int().min(72).max(1200).optional(),
  bleedMm: z.number().min(0).max(50).optional(),
  safeMarginMm: z.number().min(0).max(50).optional(),
  /** Lay-flat spine / finished thickness in millimetres (metadata only). */
  spineMm: z.number().min(0).max(200).optional(),
  templateSlug: slugSchema.optional(),
});

export const albumUpdateSchema = z.object({
  revision: z.number().int().min(1),
  name: nameSchema.optional(),
  description: descriptionSchema.nullable().optional(),
  status: albumStatusSchema.optional(),
  background: z.unknown().nullable().optional(),
  settings: z.unknown().nullable().optional(),
});

export const albumListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

// --------------------------------------------------------------------------
// Pages
// --------------------------------------------------------------------------

export const pageCreateSchema = z.object({
  templateSlug: slugSchema.optional(),
  position: z.number().int().min(0).max(100_000).optional(),
  name: z.string().trim().max(160).nullable().optional(),
});

export const pageUpdateSchema = z.object({
  templateSlug: slugSchema.nullable().optional(),
  name: z.string().trim().max(160).nullable().optional(),
  background: z.unknown().nullable().optional(),
  frames: z.array(frameInputSchema).max(MAX_FRAMES).optional(),
  texts: z.array(textInputSchema).max(MAX_TEXTS).optional(),
});

// --------------------------------------------------------------------------
// Templates
// --------------------------------------------------------------------------

export const templateListQuerySchema = z.object({
  category: templateCategorySchema.optional(),
  orientation: albumOrientationSchema.optional(),
});

export type AlbumCreateInput = z.infer<typeof albumCreateSchema>;
export type AlbumUpdateInput = z.infer<typeof albumUpdateSchema>;
export type AlbumListQueryInput = z.infer<typeof albumListQuerySchema>;
export type PageCreateInput = z.infer<typeof pageCreateSchema>;
export type PageUpdateInput = z.infer<typeof pageUpdateSchema>;
export type TemplateListQueryInput = z.infer<typeof templateListQuerySchema>;
export type FrameInputParsed = z.infer<typeof frameInputSchema>;
export type TextInputParsed = z.infer<typeof textInputSchema>;
export type AlbumOrientationValue = AlbumOrientation;
export type TemplateCategoryValue = TemplateCategory;
