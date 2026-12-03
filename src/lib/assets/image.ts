import 'server-only';

import exifr from 'exifr';
import sharp from 'sharp';

import { AppError } from '@/lib/errors';

const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp', 'tiff', 'heif', 'avif']);
const MAX_IMAGE_PIXELS = 120_000_000;

const MIME_BY_FORMAT: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  tiff: 'image/tiff',
  heif: 'image/heif',
  avif: 'image/avif',
};

const EXTENSION_BY_FORMAT: Record<string, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  tiff: 'tiff',
  heif: 'heic',
  avif: 'avif',
};

export interface ImageInfo {
  format: string;
  mimeType: string;
  extension: string;
  widthPx: number;
  heightPx: number;
  orientation: number | null;
  capturedAt: Date | null;
  cameraMake: string | null;
  cameraModel: string | null;
  lens: string | null;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  rawExif: Record<string, unknown> | null;
}

export interface ImageDerivatives {
  thumbnail: Uint8Array;
  preview: Uint8Array;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 512) : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function sanitizeExif(input: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value instanceof Date) {
      output[key] = value.toISOString();
    } else if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      output[key] = value;
    }
  }
  return output;
}

async function readExif(bytes: Uint8Array): Promise<Record<string, unknown>> {
  try {
    const parsed = await exifr.parse(Buffer.from(bytes), {
      pick: [
        'DateTimeOriginal',
        'CreateDate',
        'Make',
        'Model',
        'LensModel',
        'Orientation',
        'GPSLatitude',
        'GPSLongitude',
        'latitude',
        'longitude',
      ],
      translateValues: true,
      reviveValues: true,
      gps: true,
    });
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    // Corrupt or absent EXIF is not an upload failure. Dates are never invented.
    return {};
  }
}

export async function inspectImage(bytes: Uint8Array): Promise<ImageInfo> {
  let metadata;
  try {
    metadata = await sharp(bytes, { failOn: 'error' }).metadata();
  } catch {
    throw new AppError(415, 'unsupported_image', 'the uploaded file is not a valid image');
  }

  const format = metadata.format;
  if (!format || !ALLOWED_FORMATS.has(format)) {
    throw new AppError(415, 'unsupported_image', 'unsupported image format', {
      format: format ?? null,
    });
  }

  const width = metadata.width;
  const height = metadata.height;
  if (!width || !height) {
    throw new AppError(415, 'unsupported_image', 'the image has no readable dimensions');
  }
  if (width * height > MAX_IMAGE_PIXELS) {
    throw new AppError(413, 'image_too_large', 'the image exceeds the pixel limit', {
      width,
      height,
    });
  }

  const exif = await readExif(bytes);
  const orientation = asNumber(exif.Orientation);
  const swap = orientation !== null && orientation >= 5 && orientation <= 8;

  const latitude = asNumber(exif.latitude) ?? asNumber(exif.GPSLatitude);
  const longitude = asNumber(exif.longitude) ?? asNumber(exif.GPSLongitude);

  return {
    format,
    mimeType: MIME_BY_FORMAT[format] ?? 'application/octet-stream',
    extension: EXTENSION_BY_FORMAT[format] ?? 'bin',
    widthPx: swap ? height : width,
    heightPx: swap ? width : height,
    orientation,
    capturedAt: asDate(exif.DateTimeOriginal) ?? asDate(exif.CreateDate),
    cameraMake: asString(exif.Make),
    cameraModel: asString(exif.Model),
    lens: asString(exif.LensModel),
    gpsLatitude: latitude !== null && latitude >= -90 && latitude <= 90 ? latitude : null,
    gpsLongitude: longitude !== null && longitude >= -180 && longitude <= 180 ? longitude : null,
    rawExif: Object.keys(exif).length > 0 ? sanitizeExif(exif) : null,
  };
}

export async function renderDerivatives(
  bytes: Uint8Array,
  thumbnailSize = 480,
  previewSize = 1600,
): Promise<ImageDerivatives> {
  try {
    const pipeline = sharp(bytes, { failOn: 'error' }).rotate();
    const thumbnail = await pipeline
      .clone()
      .resize({
        width: thumbnailSize,
        height: thumbnailSize,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer();
    const preview = await pipeline
      .clone()
      .resize({
        width: previewSize,
        height: previewSize,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toBuffer();
    return { thumbnail, preview };
  } catch {
    throw new AppError(415, 'unsupported_image', 'the image could not be processed');
  }
}

/** A short-lived JPEG for VLM requests; keeps payloads bounded. */
export async function renderAiInput(bytes: Uint8Array, maxDimension: number): Promise<Uint8Array> {
  try {
    return await sharp(bytes, { failOn: 'error' })
      .rotate()
      .resize({
        width: maxDimension,
        height: maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw new AppError(415, 'unsupported_image', 'the image could not be prepared for analysis');
  }
}
