import { NextResponse } from 'next/server';

import { importPhoto } from '@/lib/assets/service';
import { importVideo, isVideoFilename, videoMimeType } from '@/lib/video/service';
import { env } from '@/lib/config/env';
import { AppError, BadRequestError } from '@/lib/errors';
import { apiRoute } from '@/lib/http/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new BadRequestError('expected a multipart form upload');
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    throw new BadRequestError('a file field is required');
  }
  if (file.size === 0) {
    throw new BadRequestError('the uploaded file is empty');
  }
  const isVideo = Boolean(videoMimeType(file.name, file.type)) || isVideoFilename(file.name);
  const maxBytes = isVideo ? env.MAX_VIDEO_MB * 1024 * 1024 : env.MAX_UPLOAD_MB * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new AppError(413, 'file_too_large', 'the file exceeds the configured upload limit', {
      maxBytes,
    });
  }

  const allowDuplicate = form.get('allowDuplicate') === 'true';
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isVideo) {
    const video = await importVideo({
      filename: file.name || 'video',
      bytes,
      mimeType: file.type,
      sourceType: 'upload',
      sourceRef: { upload: true },
      allowDuplicate,
    });
    return NextResponse.json(video, { status: video.duplicate ? 200 : 201 });
  }
  const result = await importPhoto({
    filename: file.name || 'photo',
    bytes,
    sourceType: 'upload',
    sourceRef: { upload: true },
    allowDuplicate,
  });

  return NextResponse.json(result, { status: result.duplicate ? 200 : 201 });
});
