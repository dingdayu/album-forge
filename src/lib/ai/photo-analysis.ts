import 'server-only';

import { createHash } from 'node:crypto';

import { and, eq } from 'drizzle-orm';

import { renderAiInput } from '@/lib/assets/image';
import { findAssetById, getAssetStorageKeys } from '@/lib/assets/repository';
import { photoAnalysisSchema, type PhotoAnalysis } from '@/lib/ai/schemas';
import { getAiConfig } from '@/lib/ai/settings';
import { db } from '@/lib/db/client';
import { aiAnalyses } from '@/lib/db/schema';
import { AppError, NotFoundError, errorMessage, sanitizeErrorMessage } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { getStorage } from '@/lib/storage';
import { PHOTO_ANALYST_ID } from '@/mastra/agents/photo-analyst';
import { getMastra } from '@/mastra';

const PROMPT_VERSION = 'photo-analysis-v2';
const ANALYSIS_KIND = 'understanding';

export interface PhotoAnalysisResult {
  analysis: PhotoAnalysis;
  cached: boolean;
  model: string;
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`AI request timed out after ${timeoutMs} ms`)),
        timeoutMs,
      );
    });
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateAnalysis(bytes: Uint8Array, mimeType: string): Promise<PhotoAnalysis> {
  const config = getAiConfig();
  const model = config.visionModel;
  const input = await renderAiInput(bytes, config.imageMaxDimension);
  const dataUrl = `data:image/jpeg;base64,${Buffer.from(input).toString('base64')}`;
  const agent = getMastra().getAgentById(PHOTO_ANALYST_ID);

  let lastError: unknown;
  for (let attempt = 0; attempt <= config.maxRetries; attempt += 1) {
    try {
      const response = await withTimeout(
        agent.generate(
          [
            {
              role: 'user',
              content: [
                { type: 'image', image: dataUrl, mimeType: 'image/jpeg' },
                {
                  type: 'text',
                  text: `Analyze this photograph for an album layout. The original MIME type is ${mimeType}. Identify the main subject regions, suggest a safe normalized crop if useful, and explain the composition. Preserve important subjects.`,
                },
              ],
            },
          ],
          {
            structuredOutput: {
              schema: photoAnalysisSchema,
              jsonPromptInjection: 'auto',
            },
          },
        ),
        config.timeoutSeconds * 1000,
      );

      const parsed = photoAnalysisSchema.safeParse(response.object);
      if (!parsed.success) {
        throw new AppError(502, 'ai_invalid_output', 'the AI returned an invalid analysis', {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path,
            message: issue.message,
          })),
        });
      }
      return parsed.data;
    } catch (error) {
      lastError = error;
      logger.warn(
        {
          attempt,
          model,
          error: sanitizeErrorMessage(error),
        },
        'ai.photo_analysis_attempt_failed',
      );
      if (error instanceof AppError && error.statusCode === 502) {
        break;
      }
    }
  }

  if (lastError instanceof AppError) {
    throw lastError;
  }
  throw new AppError(502, 'ai_request_failed', 'the AI gateway could not analyze the photograph', {
    reason: sanitizeErrorMessage(lastError),
  });
}

/**
 * Analyze one asset and cache the result by content + prompt + model.
 * The crop remains a recommendation; nothing is applied to the transform graph.
 */
export async function analyzePhotoAsset(assetId: string): Promise<PhotoAnalysisResult> {
  const config = getAiConfig();
  if (!config.configured) {
    throw new AppError(503, 'ai_not_configured', 'the AI gateway is not configured');
  }

  const asset = await findAssetById(assetId);
  if (!asset) {
    throw new NotFoundError('photograph not found', { assetId });
  }
  const keys = await getAssetStorageKeys(assetId);
  if (!keys) {
    throw new NotFoundError('photograph not found', { assetId });
  }

  const model = config.visionModel;
  const provider = config.provider;
  const inputHash = createHash('sha256')
    .update(
      [
        asset.checksumSha256,
        PROMPT_VERSION,
        provider,
        model,
        String(config.imageMaxDimension),
      ].join(':'),
    )
    .digest('hex');

  const existing = await db
    .select({ result: aiAnalyses.result })
    .from(aiAnalyses)
    .where(
      and(
        eq(aiAnalyses.assetId, assetId),
        eq(aiAnalyses.kind, ANALYSIS_KIND),
        eq(aiAnalyses.inputHash, inputHash),
        eq(aiAnalyses.provider, provider),
        eq(aiAnalyses.model, model),
        eq(aiAnalyses.status, 'succeeded'),
      ),
    )
    .limit(1);

  if (existing[0]?.result) {
    const cached = photoAnalysisSchema.safeParse(existing[0].result);
    if (cached.success) {
      return { analysis: cached.data, cached: true, model };
    }
  }

  let original: Uint8Array;
  try {
    original = await getStorage().get(keys.storageKey);
  } catch (error) {
    throw new AppError(502, 'storage_error', 'the original photograph could not be read', {
      reason: errorMessage(error),
    });
  }

  const analysis = await generateAnalysis(original, keys.mimeType);

  try {
    await db
      .insert(aiAnalyses)
      .values({
        assetId,
        kind: ANALYSIS_KIND,
        status: 'succeeded',
        provider,
        model,
        promptVersion: PROMPT_VERSION,
        inputHash,
        result: analysis as unknown as Record<string, unknown>,
        confidence: analysis.confidence,
        providerMetadata: {
          promptVersion: PROMPT_VERSION,
          imageMaxDimension: config.imageMaxDimension,
        },
        completedAt: new Date(),
      })
      .onConflictDoNothing();
  } catch (error) {
    // The analysis is still useful even if the cache row cannot be written.
    logger.warn({ assetId, error: sanitizeErrorMessage(error) }, 'ai.analysis_cache_write_failed');
  }

  return { analysis, cached: false, model };
}
