import 'server-only';

import { z } from 'zod';

/**
 * Environment-driven configuration, validated once at process start.
 *
 * Complex values are JSON strings in the environment, for example:
 *   FILESYSTEM_ROOTS=[{"id":"photos","label":"Photo Library","path":"/photos","readOnly":true}]
 *
 * Secrets are only read on the server. Never import this module from a client
 * component; the public `/api/v1/system/info` endpoint exposes a safe subset.
 */

const booleanFromString = z.preprocess((value) => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
  }
  return value;
}, z.boolean());

const filesystemRootSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(32)
    .regex(/^[a-z0-9][a-z0-9_-]*$/, 'root id must be a lowercase slug'),
  label: z.string().min(1).max(80),
  path: z.string().min(1),
  readOnly: z.boolean().default(true),
});

export type FilesystemRootConfig = z.infer<typeof filesystemRootSchema>;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_ENV: z.enum(['development', 'test', 'production']).optional(),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    DATABASE_URL: z.string().min(1).default('postgresql://albumforge@localhost:5432/albumforge'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(100).default(5_000),
    DB_HEALTH_TIMEOUT_MS: z.coerce.number().int().min(100).default(3_000),

    MAX_UPLOAD_MB: z.coerce.number().int().positive().max(500).default(50),
    MAX_VIDEO_MB: z.coerce.number().int().positive().max(20_000).default(2048),

    /** Optional ffmpeg/ffprobe overrides (system or LGPL build). */
    FFMPEG_PATH: z.string().optional(),
    FFPROBE_PATH: z.string().optional(),

    /** Retain completed export artefacts for this many days. */
    EXPORT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
    EXPORT_STALE_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

    ICC_PROFILE_DIR: z.string().optional().or(z.literal('')),
    ICC_PROFILE_FOGRA39: z.string().optional().or(z.literal('')),
    ICC_PROFILE_GRACOL: z.string().optional().or(z.literal('')),
    ICC_PROFILE_JAPAN_COLOR: z.string().optional().or(z.literal('')),

    STORAGE_BACKEND: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_ROOT: z.string().min(1).default('./data/storage'),
    STORAGE_KEY_PREFIX: z.string().default(''),
    S3_ENDPOINT_URL: z.string().url().optional().or(z.literal('')),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_BUCKET: z.string().min(1).default('albumforge'),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_FORCE_PATH_STYLE: booleanFromString.default(true),
    S3_PRESIGN_EXPIRES_SECONDS: z.coerce.number().int().positive().default(900),

    FILESYSTEM_ROOTS: z.string().default('[]'),

    AI_PROVIDER: z.enum(['openai-compatible']).default('openai-compatible'),
    AI_BASE_URL: z.string().url().optional().or(z.literal('')),
    AI_API_KEY: z.string().optional(),
    /** Alias for deployments that keep the LiteLLM key under its native name. */
    LITELLM_API_KEY: z.string().optional(),
    AI_VISION_MODEL: z.string().optional(),
    AI_TEXT_MODEL: z.string().optional(),
    AI_TIMEOUT_SECONDS: z.coerce.number().positive().default(60),
    AI_MAX_CONCURRENCY: z.coerce.number().int().positive().default(4),
    AI_MAX_RETRIES: z.coerce.number().int().min(0).default(2),
    AI_SUPPORTS_STRUCTURED_OUTPUTS: booleanFromString.default(true),
    AI_IMAGE_MAX_DIMENSION: z.coerce.number().int().min(256).max(4096).default(1568),

    /** Optional semantic ranking of video candidate frames through the vision model. */
    VIDEO_AI_RANKING: booleanFromString.default(true),
    /** Reserved for a future native video-input model; not used by the image adapter. */
    VIDEO_AI_NATIVE_MODEL: z.string().optional(),
    VIDEO_AI_MAX_FRAMES: z.coerce.number().int().min(2).max(16).default(8),

    GPU_BACKEND: z
      .enum(['auto', 'none', 'cpu', 'cuda', 'rocm', 'openvino', 'coreml', 'directml'])
      .default('auto'),
    GPU_DEVICE: z.string().optional(),
    GPU_WORKER_URL: z.string().url().optional().or(z.literal('')),
    GPU_PROBE_TIMEOUT_MS: z.coerce.number().int().min(100).max(10_000).default(1_500),
  })
  .superRefine((value, ctx) => {
    if (value.STORAGE_BACKEND === 's3' && !value.S3_BUCKET.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_BUCKET'],
        message: 'S3_BUCKET is required when STORAGE_BACKEND=s3',
      });
    }
    if (value.S3_ACCESS_KEY_ID && !value.S3_SECRET_ACCESS_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_SECRET_ACCESS_KEY'],
        message: 'S3_SECRET_ACCESS_KEY is required when S3_ACCESS_KEY_ID is set',
      });
    }
  });

type ParsedEnv = z.infer<typeof envSchema>;

export interface Env extends Omit<ParsedEnv, 'FILESYSTEM_ROOTS'> {
  environment: 'development' | 'test' | 'production';
  filesystemRoots: FilesystemRootConfig[];
  aiConfigured: boolean;
}

export function parseFilesystemRoots(raw: string): FilesystemRootConfig[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('FILESYSTEM_ROOTS must be valid JSON');
  }

  const result = z.array(filesystemRootSchema).safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
    throw new Error(`FILESYSTEM_ROOTS is invalid: ${issues}`);
  }

  const ids = result.data.map((root) => root.id);
  if (new Set(ids).size !== ids.length) {
    throw new Error('FILESYSTEM_ROOTS contains duplicate ids');
  }
  return result.data;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  const data = parsed.data;
  const filesystemRoots = parseFilesystemRoots(data.FILESYSTEM_ROOTS);

  const aiKey = data.AI_API_KEY?.trim() || data.LITELLM_API_KEY?.trim();
  return {
    ...data,
    environment: data.APP_ENV ?? data.NODE_ENV,
    filesystemRoots,
    aiConfigured: Boolean(data.AI_BASE_URL && aiKey && data.AI_VISION_MODEL),
  };
}

export const env = loadEnv();
