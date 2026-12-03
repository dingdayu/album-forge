import 'server-only';

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { env } from '@/lib/config/env';
import { AppError } from '@/lib/errors';

let provider: ReturnType<typeof createOpenAICompatible> | undefined;

/**
 * LiteLLM is addressed through the OpenAI-compatible provider. The base URL
 * must include `/v1` (for example http://litellm.example.com:4000/v1). No request is made
 * until a model is actually used.
 */
export function getAiProvider() {
  if (!env.aiConfigured) {
    throw new AppError(503, 'ai_not_configured', 'the AI gateway is not configured', {
      required: ['AI_BASE_URL', 'AI_API_KEY', 'AI_VISION_MODEL'],
    });
  }

  provider ??= createOpenAICompatible({
    name: 'litellm',
    baseURL: env.AI_BASE_URL as string,
    apiKey: (env.AI_API_KEY || env.LITELLM_API_KEY) as string,
    supportsStructuredOutputs: env.AI_SUPPORTS_STRUCTURED_OUTPUTS,
    includeUsage: true,
  });
  return provider;
}

export function visionModel() {
  if (!env.AI_VISION_MODEL) {
    throw new AppError(503, 'ai_not_configured', 'AI_VISION_MODEL is not configured');
  }
  return getAiProvider()(env.AI_VISION_MODEL);
}

export function textModel() {
  if (!env.AI_TEXT_MODEL) {
    throw new AppError(503, 'ai_not_configured', 'AI_TEXT_MODEL is not configured');
  }
  return getAiProvider()(env.AI_TEXT_MODEL);
}
