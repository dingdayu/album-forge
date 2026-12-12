import { z } from 'zod';

import {
  AI_SETTINGS_KEY,
  loadStoredAiSettings,
  publicAiSettings,
  reloadAiConfig,
  setAiConfig,
  type StoredAiSettings,
} from '@/lib/ai/settings';
import { resetMastra } from '@/mastra';
import { resetAiProvider } from '@/lib/ai/provider';
import { BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';
import { putSetting } from '@/lib/settings/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const settingsSchema = z
  .object({
    baseUrl: z.string().url().or(z.literal('')).optional(),
    apiKey: z.string().max(500).optional(),
    clearApiKey: z.boolean().optional(),
    visionModel: z.string().max(200).optional(),
    textModel: z.string().max(200).optional(),
    timeoutSeconds: z.number().min(1).max(600).optional(),
    maxConcurrency: z.number().int().min(1).max(100).optional(),
    maxRetries: z.number().int().min(0).max(10).optional(),
    supportsStructuredOutputs: z.boolean().optional(),
    imageMaxDimension: z.number().int().min(256).max(4096).optional(),
    videoRanking: z.boolean().optional(),
    videoMaxFrames: z.number().int().min(2).max(16).optional(),
  })
  .strict();

function nextStored(
  existing: StoredAiSettings | null,
  input: z.infer<typeof settingsSchema>,
): StoredAiSettings {
  const stored: StoredAiSettings = existing ? { ...existing } : {};
  if (input.baseUrl !== undefined) stored.baseUrl = input.baseUrl.trim();
  if (input.visionModel !== undefined) stored.visionModel = input.visionModel.trim();
  if (input.textModel !== undefined) stored.textModel = input.textModel.trim();
  if (input.timeoutSeconds !== undefined) stored.timeoutSeconds = input.timeoutSeconds;
  if (input.maxConcurrency !== undefined) stored.maxConcurrency = input.maxConcurrency;
  if (input.maxRetries !== undefined) stored.maxRetries = input.maxRetries;
  if (input.supportsStructuredOutputs !== undefined) {
    stored.supportsStructuredOutputs = input.supportsStructuredOutputs;
  }
  if (input.imageMaxDimension !== undefined) stored.imageMaxDimension = input.imageMaxDimension;
  if (input.videoRanking !== undefined) stored.videoRanking = input.videoRanking;
  if (input.videoMaxFrames !== undefined) stored.videoMaxFrames = input.videoMaxFrames;

  if (input.clearApiKey) {
    stored.apiKey = '';
  } else if (input.apiKey !== undefined && input.apiKey.trim().length > 0) {
    stored.apiKey = input.apiKey.trim();
  }
  return stored;
}

export const GET = apiRoute(async () => ({
  settings: publicAiSettings(await reloadAiConfig()),
}));

export const PUT = apiRoute(async (request) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequestError('request body must be valid JSON');
  }
  const input = settingsSchema.parse(body ?? {});
  const existing = await loadStoredAiSettings();
  const stored = nextStored(existing, input);
  await putSetting(AI_SETTINGS_KEY, stored as Record<string, unknown>);

  const config = setAiConfig(stored);
  resetAiProvider();
  // The Mastra agent holds a model instance; rebuild it on the next analysis.
  resetMastra();

  return { settings: publicAiSettings(config) };
});
