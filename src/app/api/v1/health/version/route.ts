import { NextResponse } from 'next/server';

import { APP_VERSION, API_VERSION, SERVICE_NAME } from '@/lib/app-meta';
import type { VersionResponse } from '@/lib/api-types';
import { env } from '@/lib/config/env';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute(async () => {
  const body: VersionResponse = {
    service: SERVICE_NAME,
    version: APP_VERSION,
    apiVersion: API_VERSION,
    environment: env.environment,
  };
  return NextResponse.json(body);
});
