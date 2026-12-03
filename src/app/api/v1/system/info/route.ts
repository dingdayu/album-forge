import { getSystemInfo } from '@/lib/system/info';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute(async () => getSystemInfo());
