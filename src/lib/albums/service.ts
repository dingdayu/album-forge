import 'server-only';

import { AppError } from '@/lib/errors';
import { getTemplate, listTemplates as listBuiltinTemplates } from '@/lib/albums/templates';
import {
  createAlbum as createAlbumRecord,
  createPage as createPageRecord,
  deleteAlbum as deleteAlbumRecord,
  deletePage as deletePageRecord,
  getAlbumDetail,
  listAlbumSummaries,
  updateAlbum as updateAlbumRecord,
  updatePage as updatePageRecord,
  type TemplatePayload,
} from '@/lib/albums/repository';
import { isUuid } from '@/lib/albums/schemas';
import type {
  AlbumCreateInput,
  AlbumListQueryInput,
  AlbumUpdateInput,
  PageCreateInput,
  PageUpdateInput,
  TemplateListQueryInput,
} from '@/lib/albums/schemas';
import type {
  AlbumDetail,
  AlbumListResponse,
  AlbumPageDetail,
  AlbumPageListResponse,
  TemplateDetail,
  TemplateListResponse,
} from '@/lib/albums/types';

/**
 * Album business rules.
 *
 * Status mapping note: the database enum is draft / active / ready / archived,
 * while the public API is draft / ready / printed / archived. There is no
 * `printed` database value, so `printed` is persisted as `ready` and read back
 * as `ready`. `active` rows (not written by this API) read as `draft`.
 */

const DEFAULT_PAGE_WIDTH_MM = 210;
const DEFAULT_PAGE_HEIGHT_MM = 297;
const DEFAULT_DPI = 300;
const DEFAULT_BLEED_MM = 3;
const DEFAULT_SAFE_MARGIN_MM = 5;

function albumNotFound(id: string): AppError {
  return new AppError(404, 'album_not_found', 'album not found', { albumId: id });
}

function pageNotFound(pageId: string): AppError {
  return new AppError(404, 'page_not_found', 'album page not found', { pageId });
}

function requireAlbumId(id: string): void {
  if (!isUuid(id)) {
    throw albumNotFound(id);
  }
}

function resolveTemplate(slug: string): TemplateDetail {
  const template = getTemplate(slug);
  if (!template) {
    throw new AppError(404, 'template_not_found', 'layout template not found', { slug });
  }
  return template;
}

function toTemplatePayload(template: TemplateDetail): TemplatePayload {
  return {
    slug: template.slug,
    pageWidthMm: template.pageWidthMm,
    pageHeightMm: template.pageHeightMm,
    frames: template.frames,
  };
}

export async function listAlbums(input: AlbumListQueryInput): Promise<AlbumListResponse> {
  return listAlbumSummaries(input.limit, input.offset);
}

export async function getAlbum(id: string): Promise<AlbumDetail> {
  requireAlbumId(id);
  const album = await getAlbumDetail(id);
  if (!album) {
    throw albumNotFound(id);
  }
  return album;
}

export async function createAlbum(input: AlbumCreateInput): Promise<AlbumDetail> {
  const template = input.templateSlug ? resolveTemplate(input.templateSlug) : null;
  const orientation = template?.orientation ?? input.orientation ?? 'portrait';

  let pageWidthMm =
    input.pageWidthMm ??
    (orientation === 'landscape' ? DEFAULT_PAGE_HEIGHT_MM : DEFAULT_PAGE_WIDTH_MM);
  let pageHeightMm =
    input.pageHeightMm ??
    (orientation === 'landscape' ? DEFAULT_PAGE_WIDTH_MM : DEFAULT_PAGE_HEIGHT_MM);

  if (template) {
    pageWidthMm = template.pageWidthMm;
    pageHeightMm = template.pageHeightMm;
  }

  const now = new Date();
  return createAlbumRecord({
    album: {
      name: input.name,
      description: input.description ?? null,
      status: 'draft',
      orientation,
      pageWidthMm,
      pageHeightMm,
      dpi: input.dpi ?? DEFAULT_DPI,
      bleedMm: input.bleedMm ?? DEFAULT_BLEED_MM,
      safeMarginMm: input.safeMarginMm ?? DEFAULT_SAFE_MARGIN_MM,
      background: {},
      settings:
        input.spineMm === undefined || input.spineMm === null ? {} : { spineMm: input.spineMm },
      revision: 1,
      createdAt: now,
      updatedAt: now,
    },
    template: template ? toTemplatePayload(template) : null,
  });
}

export async function updateAlbum(id: string, input: AlbumUpdateInput): Promise<AlbumDetail> {
  requireAlbumId(id);
  const result = await updateAlbumRecord({
    id,
    revision: input.revision,
    name: input.name,
    description: input.description,
    status: input.status,
    background: input.background,
    settings: input.settings,
  });

  if (result.status === 'not_found') {
    throw albumNotFound(id);
  }
  if (result.status === 'conflict') {
    throw new AppError(
      409,
      'revision_conflict',
      'album was modified by another session; reload and retry',
      { currentRevision: result.currentRevision, expectedRevision: input.revision },
    );
  }
  return result.album;
}

export async function deleteAlbum(id: string): Promise<void> {
  requireAlbumId(id);
  const deleted = await deleteAlbumRecord(id);
  if (!deleted) {
    throw albumNotFound(id);
  }
}

export async function listAlbumPages(id: string): Promise<AlbumPageListResponse> {
  const album = await getAlbum(id);
  return { items: album.pages };
}

export async function createAlbumPage(
  id: string,
  input: PageCreateInput,
): Promise<AlbumPageDetail> {
  requireAlbumId(id);
  const template = input.templateSlug ? resolveTemplate(input.templateSlug) : null;
  const result = await createPageRecord({
    projectId: id,
    position: input.position,
    name: input.name ?? null,
    template: template ? toTemplatePayload(template) : null,
  });
  if (result.status === 'not_found') {
    throw albumNotFound(id);
  }
  return result.page;
}

export async function updateAlbumPage(
  id: string,
  pageId: string,
  input: PageUpdateInput,
): Promise<{ page: AlbumPageDetail; albumRevision: number }> {
  requireAlbumId(id);
  if (!isUuid(pageId)) {
    throw pageNotFound(pageId);
  }

  let templateProvided = false;
  let template: TemplatePayload | null = null;
  if (input.templateSlug !== undefined) {
    templateProvided = true;
    if (input.templateSlug !== null) {
      template = toTemplatePayload(resolveTemplate(input.templateSlug));
    }
  }

  const result = await updatePageRecord({
    projectId: id,
    pageId,
    name: input.name,
    background: input.background,
    template,
    templateProvided,
    frames: input.frames,
    texts: input.texts,
  });

  if (result.status === 'not_found') {
    const album = await getAlbumDetail(id);
    if (!album) {
      throw albumNotFound(id);
    }
    throw pageNotFound(pageId);
  }
  return { page: result.page, albumRevision: result.albumRevision };
}

export async function deleteAlbumPage(id: string, pageId: string): Promise<void> {
  requireAlbumId(id);
  if (!isUuid(pageId)) {
    throw pageNotFound(pageId);
  }
  const result = await deletePageRecord(id, pageId);
  if (result.status === 'not_found') {
    const album = await getAlbumDetail(id);
    if (!album) {
      throw albumNotFound(id);
    }
    throw pageNotFound(pageId);
  }
}

export function listTemplates(input: TemplateListQueryInput): TemplateListResponse {
  return { items: listBuiltinTemplates(input) };
}

export function getTemplateDetail(slug: string): TemplateDetail {
  return resolveTemplate(slug);
}
