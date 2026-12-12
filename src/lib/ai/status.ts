import 'server-only';

import type { AiStatus } from '@/lib/api-types';

import { getAiConfig } from './settings';

function hostOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

export function getAiStatus(): AiStatus {
  const config = getAiConfig();
  return {
    configured: config.configured,
    provider: config.provider,
    baseUrlHost: hostOf(config.baseUrl),
    visionModel: config.visionModel || null,
    textModel: config.textModel || null,
    structuredOutputs: config.supportsStructuredOutputs,
    mastraAgents: ['photo-analyst'],
  };
}
