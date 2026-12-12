import { APP_NAME, APP_VERSION, API_VERSION } from '@/lib/app-meta';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';

export const GET = apiRoute(async () => ({
  name: `${APP_NAME} API`,
  version: APP_VERSION,
  apiVersion: API_VERSION,
  endpoints: [
    '/api/v1/health/live',
    '/api/v1/health/ready',
    '/api/v1/health/version',
    '/api/v1/system/info',
    '/api/v1/system/capabilities',
    '/api/v1/system/color-profiles',
    '/api/v1/filesystem/roots',
    '/api/v1/filesystem/entries?root=<id>&path=<relative>',
    '/api/v1/assets',
    '/api/v1/assets/upload',
    '/api/v1/assets/import',
    '/api/v1/assets/<id>',
    '/api/v1/assets/<id>/thumbnail',
    '/api/v1/assets/<id>/content',
    '/api/v1/assets/<id>/proxy',
    '/api/v1/assets/<id>/proof',
    '/api/v1/assets/<id>/proof/report',
    '/api/v1/assets/<id>/analyze',
    '/api/v1/albums',
    '/api/v1/albums/<id>',
    '/api/v1/albums/<id>/pages',
    '/api/v1/albums/<id>/pages/<pageId>',
    '/api/v1/albums/<id>/pages/<pageId>/soft-proof',
    '/api/v1/albums/<id>/export',
    '/api/v1/albums/<id>/photos/export',
    '/api/v1/albums/<id>/preflight',
    '/api/v1/templates',
    '/api/v1/templates/<slug>',
    '/api/v1/ai/status',
    '/api/v1/ai/settings',
    '/api/v1/ai/test',
  ],
}));
