import { generateText } from 'ai';

import { textModel } from '@/lib/ai/provider';
import { getAiConfig } from '@/lib/ai/settings';
import { AppError, sanitizeErrorMessage } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Connectivity check for the configured OpenAI-compatible gateway. It uses the
 * text model so it does not consume vision tokens.
 */
export const POST = apiRoute(async () => {
  const config = getAiConfig();
  if (!config.configured || !config.textModel) {
    throw new AppError(503, 'ai_not_configured', 'AI text model is not configured');
  }

  try {
    const result = await generateText({
      model: textModel(),
      prompt: 'Reply with exactly: OK',
      maxOutputTokens: 8,
      temperature: 0,
    });
    return { ok: true, text: result.text.trim(), model: config.textModel };
  } catch (error) {
    throw new AppError(502, 'ai_request_failed', 'the AI gateway did not answer', {
      reason: sanitizeErrorMessage(error),
    });
  }
});
