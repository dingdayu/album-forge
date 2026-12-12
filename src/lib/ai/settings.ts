import 'server-only';

import { env, type Env } from '@/lib/config/env';
import { getSetting } from '@/lib/settings/repository';

export const AI_SETTINGS_KEY = 'ai';

export interface StoredAiSettings {
  baseUrl?: string | null;
  apiKey?: string | null;
  visionModel?: string | null;
  textModel?: string | null;
  timeoutSeconds?: number | null;
  maxConcurrency?: number | null;
  maxRetries?: number | null;
  supportsStructuredOutputs?: boolean | null;
  imageMaxDimension?: number | null;
  videoRanking?: boolean | null;
  videoMaxFrames?: number | null;
}

export interface AiRuntimeConfig {
  provider: 'openai-compatible';
  baseUrl: string;
  apiKey: string;
  visionModel: string;
  textModel: string;
  timeoutSeconds: number;
  maxConcurrency: number;
  maxRetries: number;
  supportsStructuredOutputs: boolean;
  imageMaxDimension: number;
  videoRanking: boolean;
  videoMaxFrames: number;
  configured: boolean;
  source: 'database' | 'environment';
}

export interface PublicAiSettings {
  provider: 'openai-compatible';
  baseUrl: string;
  hasApiKey: boolean;
  visionModel: string;
  textModel: string;
  timeoutSeconds: number;
  maxConcurrency: number;
  maxRetries: number;
  supportsStructuredOutputs: boolean;
  imageMaxDimension: number;
  videoRanking: boolean;
  videoMaxFrames: number;
  configured: boolean;
  source: 'database' | 'environment';
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function boolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function configFromEnv(source: Env = env): AiRuntimeConfig {
  const baseUrl = source.AI_BASE_URL?.trim() || '';
  const apiKey = (source.AI_API_KEY || source.LITELLM_API_KEY || '').trim();
  const visionModel = source.AI_VISION_MODEL?.trim() || '';
  return {
    provider: source.AI_PROVIDER,
    baseUrl,
    apiKey,
    visionModel,
    textModel: source.AI_TEXT_MODEL?.trim() || '',
    timeoutSeconds: source.AI_TIMEOUT_SECONDS,
    maxConcurrency: source.AI_MAX_CONCURRENCY,
    maxRetries: source.AI_MAX_RETRIES,
    supportsStructuredOutputs: source.AI_SUPPORTS_STRUCTURED_OUTPUTS,
    imageMaxDimension: source.AI_IMAGE_MAX_DIMENSION,
    videoRanking: source.VIDEO_AI_RANKING,
    videoMaxFrames: source.VIDEO_AI_MAX_FRAMES,
    configured: Boolean(baseUrl && apiKey && visionModel),
    source: 'environment',
  };
}

export function mergeAiSettings(
  stored: StoredAiSettings | null,
  source: Env = env,
): AiRuntimeConfig {
  const base = configFromEnv(source);
  const baseUrl = text(stored?.baseUrl, base.baseUrl);
  const apiKey = text(stored?.apiKey, base.apiKey);
  const visionModel = text(stored?.visionModel, base.visionModel);
  return {
    ...base,
    baseUrl,
    apiKey,
    visionModel,
    textModel: text(stored?.textModel, base.textModel),
    timeoutSeconds: number(stored?.timeoutSeconds, base.timeoutSeconds),
    maxConcurrency: number(stored?.maxConcurrency, base.maxConcurrency),
    maxRetries: number(stored?.maxRetries, base.maxRetries),
    supportsStructuredOutputs: boolean(
      stored?.supportsStructuredOutputs,
      base.supportsStructuredOutputs,
    ),
    imageMaxDimension: number(stored?.imageMaxDimension, base.imageMaxDimension),
    videoRanking: boolean(stored?.videoRanking, base.videoRanking),
    videoMaxFrames: number(stored?.videoMaxFrames, base.videoMaxFrames),
    configured: Boolean(baseUrl && apiKey && visionModel),
    source: stored ? 'database' : 'environment',
  };
}

export function publicAiSettings(config: AiRuntimeConfig): PublicAiSettings {
  const { apiKey, ...rest } = config;
  return { ...rest, hasApiKey: Boolean(apiKey) };
}

let cached: AiRuntimeConfig | null = null;

export function getAiConfig(): AiRuntimeConfig {
  return cached ?? configFromEnv();
}

export function setAiConfig(stored: StoredAiSettings | null): AiRuntimeConfig {
  cached = mergeAiSettings(stored);
  return cached;
}

export async function reloadAiConfig(): Promise<AiRuntimeConfig> {
  try {
    const stored = (await getSetting(AI_SETTINGS_KEY)) as StoredAiSettings | null;
    cached = mergeAiSettings(stored);
  } catch {
    cached = configFromEnv();
  }
  return cached;
}

export async function loadStoredAiSettings(): Promise<StoredAiSettings | null> {
  return (await getSetting(AI_SETTINGS_KEY)) as StoredAiSettings | null;
}
