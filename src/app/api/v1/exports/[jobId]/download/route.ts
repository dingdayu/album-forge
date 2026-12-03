import { Readable } from 'node:stream';

import { NextResponse } from 'next/server';

import { NotFoundError } from '@/lib/errors';
import { getExportJobArtifact } from '@/lib/export/jobs';
import { apiRoute } from '@/lib/http/api-route';
import { getStorage } from '@/lib/storage';
import { ObjectNotFoundError } from '@/lib/storage/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function contentDisposition(filename: string): string {
  const ascii = filename.replaceAll(/[^\x20-\x7e]/g, '_').replaceAll('"', '');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function artifactNotFound(jobId: string): NotFoundError {
  return new NotFoundError('export artifact not found', { jobId });
}

export const GET = apiRoute<{ jobId: string }>(async (_request, { params }) => {
  const artifact = await getExportJobArtifact(params.jobId);
  if (!artifact) {
    throw artifactNotFound(params.jobId);
  }

  const storage = getStorage();
  const headers: Record<string, string> = {
    'Content-Type': 'application/pdf',
    'Content-Disposition': contentDisposition(artifact.filename),
    'Cache-Control': 'no-store',
  };
  if (artifact.sizeBytes !== null) {
    headers['Content-Length'] = String(artifact.sizeBytes);
  }

  try {
    if (storage.getStream) {
      const stream = await storage.getStream(artifact.storageKey);
      return new NextResponse(Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>, {
        status: 200,
        headers,
      });
    }

    const bytes = await storage.get(artifact.storageKey);
    return new NextResponse(Buffer.from(bytes), { status: 200, headers });
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      throw artifactNotFound(params.jobId);
    }
    throw error;
  }
});
