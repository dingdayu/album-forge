import { NextResponse } from 'next/server';
import { z } from 'zod';

import { AppError, BadRequestError } from '@/lib/errors';
import { PROOF_MAX_DIMENSION, renderProof } from '@/lib/edit/render';
import { parseEditRecipe } from '@/lib/edit/recipe';
import { apiRoute } from '@/lib/http/api-route';
import { bytesToResponseBody } from '@/lib/http/body';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 32 * 1024;

/**
 * POST /api/v1/assets/[id]/proof
 *
 * Body (primary shape, documented):
 *   { "recipe": EditRecipeV1, "maxDimension"?: 256..4000 }
 *
 * A bare recipe object is also accepted for convenience. The response is the
 * authoritative JPEG rendered from the immutable original (not the proxy).
 */
const proofBodySchema = z.object({
  recipe: z.unknown(),
  maxDimension: z.number().int().min(256).max(PROOF_MAX_DIMENSION).optional(),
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
  const parsed = proofBodySchema.parse(envelope);
  const recipe = parseEditRecipe(parsed.recipe);

  const proof = await renderProof(params.id, recipe, {
    maxDimension: parsed.maxDimension,
  });

  return new NextResponse(bytesToResponseBody(proof.bytes), {
    headers: {
      'Content-Type': proof.mimeType,
      'Content-Length': String(proof.bytes.byteLength),
      'Cache-Control': 'no-store',
      'X-AlbumForge-Recipe-Version': '1',
      'X-AlbumForge-Proof-Source': proof.source,
      'X-AlbumForge-Width': String(proof.width),
      'X-AlbumForge-Height': String(proof.height),
      'X-AlbumForge-Render-Ms': String(proof.renderMs),
    },
  });
});
