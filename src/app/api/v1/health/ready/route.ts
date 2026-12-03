import { NextResponse } from 'next/server';

import { checkReadiness } from '@/lib/health';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute(async () => {
  const body = await checkReadiness();
  return NextResponse.json(body, { status: body.status === 'ready' ? 200 : 503 });
});
