import 'server-only';

import type { AiStatus } from '@/lib/api-types';
import { env } from '@/lib/config/env';

function hostOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

export function getAiStatus(): AiStatus {
  return {
    configured: env.aiConfigured,
    provider: env.AI_PROVIDER,
    baseUrlHost: hostOf(env.AI_BASE_URL),
    visionModel: env.AI_VISION_MODEL?.trim() || null,
    textModel: env.AI_TEXT_MODEL?.trim() || null,
    structuredOutputs: env.AI_SUPPORTS_STRUCTURED_OUTPUTS,
    mastraAgents: ['photo-analyst'],
  };
}
