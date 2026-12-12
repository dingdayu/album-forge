import 'server-only';

import { Agent } from '@mastra/core/agent';

import { AppError } from '@/lib/errors';
import { visionModel } from '@/lib/ai/provider';
import { getAiConfig } from '@/lib/ai/settings';

export const PHOTO_ANALYST_ID = 'photo-analyst';

const INSTRUCTIONS = `You are AlbumForge's photo composition analyst.
Return only the structured object requested by the schema.

Rules:
- Coordinates are normalized to the ORIGINAL image with a top-left origin; all values are 0..1.
- A subject bbox is [left, top, right, bottom] and must contain the subject, not the whole frame.
- Identify people, animals, landscapes, objects, and event context only when visible.
- Classify the scene as one of: portrait, people, landscape, nature, city, indoor, food, pet, event, night, other.
- Count visible faces in face_count (0 when none are visible or identifiable).
- Recommend a look preset (natural, warm, cool, film, vivid, mono) and modest exposure/contrast/saturation/temperature/tint/sharpen values. Prefer natural or warm for portraits, vivid for nature/food, cool for night/city, mono only when the image clearly suits it.
- Protect faces and important subjects. Never recommend a crop that removes the main subject.
- The crop recommendation is advisory. Do not assume it will be applied automatically.
- If no safe crop is appropriate, return crop_recommendation: null.
- Capture dates must come from metadata, never from visual guesses. Do not invent dates.
- Be concise and concrete in "reason".`;

export function createPhotoAnalystAgent(): Agent {
  if (!getAiConfig().configured) {
    throw new AppError(503, 'ai_not_configured', 'the AI gateway is not configured');
  }

  return new Agent({
    id: PHOTO_ANALYST_ID,
    name: 'Photo Analyst',
    instructions: INSTRUCTIONS,
    model: visionModel(),
  });
}
