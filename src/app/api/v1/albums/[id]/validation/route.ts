import { validateAlbumForExport } from '@/lib/albums/validation';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiRoute<{ id: string }>(async (_request, { params }) =>
  validateAlbumForExport(params.id),
);
