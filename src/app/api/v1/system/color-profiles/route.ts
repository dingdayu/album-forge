import { listColorProfiles } from '@/lib/export/profiles';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute(async () => ({
  profiles: await listColorProfiles(),
}));
