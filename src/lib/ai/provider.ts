import 'server-only';

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { AppError } from '@/lib/errors';

import { getAiConfig } from './settings';

let provider: ReturnType<typeof createOpenAICompatible> | undefined;
let providerKey = '';

/**
 * LiteLLM is addressed through the OpenAI-compatible provider. The base URL
 * must include `/v1` (for example http://litellm.example.com:4000/v1). No request is made
 * until a model is actually used.
 */
export function getAiProvider() {
  const config = getAiConfig();
  if (!config.configured) {
    throw new AppError(503, 'ai_not_configured', 'the AI gateway is not configured', {
      required: ['baseUrl', 'apiKey', 'visionModel'],
    });
  }

  const nextKey = `${config.baseUrl}\u0000${config.apiKey}\u0000${config.supportsStructuredOutputs}`;
  if (!provider || providerKey !== nextKey) {
    provider = createOpenAICompatible({
      name: 'litellm',
      baseURL: config.baseUrl,
      apiKey: config.apiKey,
      supportsStructuredOutputs: config.supportsStructuredOutputs,
      includeUsage: true,
    });
    providerKey = nextKey;
  }
  return provider;
}

/** Drop the cached SDK client after settings change. */
export function resetAiProvider(): void {
  provider = undefined;
  providerKey = '';
}

export function visionModel() {
  const config = getAiConfig();
  if (!config.visionModel) {
    throw new AppError(503, 'ai_not_configured', 'the vision model is not configured');
  }
  return getAiProvider()(config.visionModel);
}

export function textModel() {
  const config = getAiConfig();
  if (!config.textModel) {
    throw new AppError(503, 'ai_not_configured', 'the text model is not configured');
  }
  return getAiProvider()(config.textModel);
}
