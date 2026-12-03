import { z } from 'zod';

import { AppError, BadRequestError } from '@/lib/errors';
import { renderProofReport } from '@/lib/edit/render';
import { parseEditRecipe } from '@/lib/edit/recipe';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 32 * 1024;

/**
 * POST /api/v1/assets/[id]/proof/report
 *
 * Body (primary shape, documented):
 *   { "recipe": EditRecipeV1, "sampleSize"?: 256..1024 }
 *
 * Renders the same recipe from the original and from the cached edit proxy at
 * `sampleSize`, then returns measured CIEDE2000 statistics and geometry. A bare
 * recipe object is also accepted for convenience.
 *
 * ADR-16 target: preview vs proof ΔE00 p95 <= 2.0 and max <= 4.0. The numbers
 * returned here are measurements, never targets.
 */
const reportBodySchema = z.object({
  recipe: z.unknown(),
  sampleSize: z.number().int().min(256).max(1024).optional(),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function payloadTooLarge(): AppError {
  return new AppError(413, 'payload_too_large', 'the request body exceeds 32 KB', {
    maxBytes: MAX_BODY_BYTES,
  });
}

export const POST = apiRoute<{ id: string }>(async (request, { params }) => {
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw payloadTooLarge();
  }

  const text = await request.text();
  if (byteLength(text) > MAX_BODY_BYTES) {
    throw payloadTooLarge();
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new BadRequestError('request body must be valid JSON');
  }

  const envelope = isRecord(body) && 'recipe' in body ? body : { recipe: body };
  const parsed = reportBodySchema.parse(envelope);
  const recipe = parseEditRecipe(parsed.recipe);

  return renderProofReport(params.id, recipe, {
    sampleSize: parsed.sampleSize,
  });
});
