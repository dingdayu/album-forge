import { APP_VERSION, SERVICE_NAME } from '@/lib/app-meta';
import type { LiveResponse } from '@/lib/api-types';
import { env } from '@/lib/config/env';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute(async () => {
  const body: LiveResponse = {
    status: 'ok',
    service: SERVICE_NAME,
    version: APP_VERSION,
    environment: env.environment,
    time: new Date().toISOString(),
  };
  return body;
});
