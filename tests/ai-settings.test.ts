import { describe, expect, it } from 'vitest';

import { configFromEnv, mergeAiSettings, publicAiSettings } from '@/lib/ai/settings';
import { loadEnv } from '@/lib/config/env';

const baseEnv = loadEnv({
  NODE_ENV: 'test',
  AI_BASE_URL: 'http://env.example.com:4000/v1',
  AI_API_KEY: 'env-key',
  AI_VISION_MODEL: 'env-vision',
  AI_TEXT_MODEL: 'env-text',
});

describe('AI runtime settings', () => {
  it('uses environment values when no web settings exist', () => {
    const config = configFromEnv(baseEnv);
    expect(config).toMatchObject({
      baseUrl: 'http://env.example.com:4000/v1',
      apiKey: 'env-key',
      visionModel: 'env-vision',
      textModel: 'env-text',
      configured: true,
      source: 'environment',
    });
  });

  it('lets stored web settings override the environment', () => {
    const config = mergeAiSettings(
      {
        baseUrl: 'http://web.example.com:4000/v1',
        apiKey: 'web-key',
        visionModel: 'web-vision',
        textModel: 'web-text',
        timeoutSeconds: 30,
        videoRanking: false,
      },
      baseEnv,
    );
    expect(config).toMatchObject({
      baseUrl: 'http://web.example.com:4000/v1',
      apiKey: 'web-key',
      visionModel: 'web-vision',
      textModel: 'web-text',
      timeoutSeconds: 30,
      videoRanking: false,
      source: 'database',
    });
  });

  it('falls back per field and reports an unconfigured gateway', () => {
    const config = mergeAiSettings({ baseUrl: '', apiKey: '', visionModel: '' }, baseEnv);
    expect(config).toMatchObject({
      baseUrl: 'http://env.example.com:4000/v1',
      visionModel: 'env-vision',
      configured: true,
    });
    expect(publicAiSettings(config)).not.toHaveProperty('apiKey');
    expect(publicAiSettings(config).hasApiKey).toBe(true);
  });
});
