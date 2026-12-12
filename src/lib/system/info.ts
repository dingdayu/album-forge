import 'server-only';

import type { SystemInfoResponse } from '@/lib/api-types';
import { APP_NAME, APP_VERSION, API_VERSION } from '@/lib/app-meta';
import { env } from '@/lib/config/env';
import { getAiStatus } from '@/lib/ai/status';
import { getAiConfig } from '@/lib/ai/settings';
import { getFilesystemBrowser } from '@/lib/fs';

/** Public runtime information: no host paths, no credentials, no secrets. */
export async function getSystemInfo(): Promise<SystemInfoResponse> {
  const roots = await getFilesystemBrowser().listRoots();
  return {
    name: APP_NAME,
    version: APP_VERSION,
    apiVersion: API_VERSION,
    environment: env.environment,
    storageBackend: env.STORAGE_BACKEND,
    aiConfigured: getAiConfig().configured,
    ai: getAiStatus(),
    maxUploadMb: env.MAX_UPLOAD_MB,
    filesystemRoots: roots,
    features: {
      photoLibrary: true,
      albumDesigner: true,
      aiAssistant: true,
      printExport: true,
    },
  };
}
