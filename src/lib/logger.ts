import 'server-only';

import pino from 'pino';

import { env } from '@/lib/config/env';
import { SERVICE_NAME } from '@/lib/app-meta';

/**
 * Structured server logs. Production emits one JSON object per line; development
 * keeps JSON too so log parsing is identical everywhere. Never log secrets,
 * Authorization headers or storage credentials.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: SERVICE_NAME },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: ['req.headers.authorization', 'headers.authorization', '*.apiKey', '*.secretAccessKey'],
    censor: '[redacted]',
  },
});
