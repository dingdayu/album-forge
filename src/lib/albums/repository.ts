import 'server-only';

import { randomUUID } from 'node:crypto';

import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { db } from '@/lib/db/client';
import { mergeTemplateFramesWithAssets } from '@/lib/albums/templates';
import {
  albumPages,
  albumProjects,
  photoFrames,
  textElements,
  type AlbumPage,
  type AlbumProject,
  type JsonObject,
  type PhotoFrame,
  type ProjectStatus,
  type TextElement,
} from '@/lib/db/schema';
import type {
  AlbumDetail,
  AlbumListResponse,
  AlbumPageDetail,
  AlbumStatus,
  AlbumSummary,
  FrameDetail,
  TextDetail,
  TextInput,
} from '@/lib/albums/types';

/**
 * Database access for albums, pages, frames and texts.
 *
 * Repositories never throw domain errors: they return discriminated results so
 * the service layer can decide which `AppError` (and which machine-readable
 * code) the API should expose. All multi-row writes run in one transaction.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Transaction;

const albumColumns = getTableColumns(albumProjects);

/**
 * The database status enum is draft / active / ready / archived, while the
 * public API exposes draft / ready / printed / archived. `active` is treated as
 * draft, and `printed` (which the schema has no distinct value for) is stored as
 * `ready`. See docs in service.ts.
 */
const DB_STATUS_TO_API: Record<ProjectStatus, AlbumStatus> = {
  draft: 'draft',
  active: 'draft',
  ready: 'ready',
  archived: 'archived',
};

const API_STATUS_TO_DB: Record<AlbumStatus, ProjectStatus> = {
  draft: 'draft',
  ready: 'ready',
  printed: 'ready',
  archived: 'archived',
};

function toApiOrientation(value: AlbumProject['orientation']): 'portrait' | 'landscape' {
  return value === 'landscape' ? 'landscape' : 'portrait';
}

export function toAlbumSummary(row: AlbumProject, pageCount: number): AlbumSummary {
  return {
    id: row.id,
    name: row.name,
    status: DB_STATUS_TO_API[row.status],
    orientation: toApiOrientation(row.orientation),
    pageWidthMm: row.pageWidthMm,
    pageHeightMm: row.pageHeightMm,
    dpi: row.dpi,
    revision: row.revision,
    pageCount,
    updatedAt: row.updatedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function jsonOrEmpty(value: unknown): JsonObject {
  return value === undefined || value === null ? {} : (value as JsonObject);
}

/**
 * Frame recipes keep `null` as a meaningful value ("no edit"), unlike
 * `jsonOrEmpty`: both undefined and null map to SQL NULL.
 */
function recipeOrNull(value: unknown): JsonObject | null {
  return value === undefined || value === null ? null : (value as JsonObject);
}

function templateSlugFromLayout(layout: JsonObject): string | null {
  return typeof layout.templateSlug === 'string' ? layout.templateSlug : null;
}

function toFrameDetail(row: PhotoFrame): FrameDetail {
  return {
    id: row.id,
    pageId: row.pageId,
    position: row.position,
    assetId: row.assetId,
    x: row.x,
    y: row.y,
    width: row.width,
    height: row.height,
    photoWidthMm: row.photoWidthMm,
    photoHeightMm: row.photoHeightMm,
    paddingMm: row.paddingMm,
    fit: row.fit,
    border: row.border,
    background: row.background,
    recipe: row.recipe,
    zIndex: row.zIndex,
    locked: row.locked,
  };
}

function toTextDetail(row: TextElement): TextDetail {
  return {
    id: row.id,
    pageId: row.pageId,
    frameId: row.frameId,
    kind: row.kind,
    content: row.content,
    positionX: row.positionX,
    positionY: row.positionY,
    width: row.width,
    height: row.height,
    alignment: row.alignment,
    typography: row.typography,
  };
}

function toPageDetail(
  page: AlbumPage,
  project: Pick<AlbumProject, 'pageWidthMm' | 'pageHeightMm'>,
  frames: readonly PhotoFrame[],
  texts: readonly TextElement[],
): AlbumPageDetail {
  return {
    id: page.id,
    projectId: page.projectId,
    position: page.position,
    name: page.name,
    templateSlug: templateSlugFromLayout(page.layout),
    pageWidthMm: page.pageWidthMm ?? project.pageWidthMm,
    pageHeightMm: page.pageHeightMm ?? project.pageHeightMm,
    background: page.background,
    frames: frames.map(toFrameDetail),
    texts: texts.map(toTextDetail),
    createdAt: page.createdAt.toISOString(),
    updatedAt: page.updatedAt.toISOString(),
  };
}

function groupFrames(frames: readonly PhotoFrame[]): Map<string, PhotoFrame[]> {
  const grouped = new Map<string, PhotoFrame[]>();
  for (const frame of frames) {
    const list = grouped.get(frame.pageId);
    if (list) {
      list.push(frame);
    } else {
      grouped.set(frame.pageId, [frame]);
    }
  }
  return grouped;
}

function groupTexts(
  texts: readonly TextElement[],
  framePage: ReadonlyMap<string, string>,
): Map<string, TextElement[]> {
  const grouped = new Map<string, TextElement[]>();
  for (const text of texts) {
    const pageId = text.pageId ?? (text.frameId ? framePage.get(text.frameId) : undefined);
    if (!pageId) {
      continue;
    }
    const list = grouped.get(pageId);
    if (list) {
      list.push(text);
    } else {
      grouped.set(pageId, [text]);
    }
  }
  return grouped;
}

async function loadAlbumDetail(executor: Executor, id: string): Promise<AlbumDetail | null> {
  const [album] = await executor
    .select()
    .from(albumProjects)
    .where(eq(albumProjects.id, id))
    .limit(1);
  if (!album) {
    return null;
  }

  const pages = await executor
    .select()
    .from(albumPages)
    .where(eq(albumPages.projectId, id))
    .orderBy(asc(albumPages.position));

  const pageIds = pages.map((page) => page.id);
  let frames: PhotoFrame[] = [];
  let texts: TextElement[] = [];

  if (pageIds.length > 0) {
    frames = await executor
      .select()
      .from(photoFrames)
      .where(inArray(photoFrames.pageId, pageIds))
      .orderBy(asc(photoFrames.position), asc(photoFrames.zIndex), asc(photoFrames.id));

    const frameIds = frames.map((frame) => frame.id);
    const conditions = [inArray(textElements.pageId, pageIds)];
    if (frameIds.length > 0) {
      conditions.push(inArray(textElements.frameId, frameIds));
    }
    texts = await executor
      .select()
      .from(textElements)
      .where(or(...conditions))
      .orderBy(asc(textElements.createdAt), asc(textElements.id));
  }

  const framePage = new Map(frames.map((frame) => [frame.id, frame.pageId]));
  const framesByPage = groupFrames(frames);
  const textsByPage = groupTexts(texts, framePage);

  const pageDetails = pages.map((page) =>
    toPageDetail(page, album, framesByPage.get(page.id) ?? [], textsByPage.get(page.id) ?? []),
  );

  return {
    ...toAlbumSummary(album, pageDetails.length),
    description: album.description,
    bleedMm: album.bleedMm,
    safeMarginMm: album.safeMarginMm,
    background: album.background,
    settings: album.settings,
    pages: pageDetails,
  };
}

async function loadPageDetail(executor: Executor, pageId: string): Promise<AlbumPageDetail | null> {
  const [page] = await executor.select().from(albumPages).where(eq(albumPages.id, pageId)).limit(1);
  if (!page) {
    return null;
  }

  const [project] = await executor
    .select({ pageWidthMm: albumProjects.pageWidthMm, pageHeightMm: albumProjects.pageHeightMm })
    .from(albumProjects)
    .where(eq(albumProjects.id, page.projectId))
    .limit(1);

  const frames = await executor
    .select()
    .from(photoFrames)
    .where(eq(photoFrames.pageId, pageId))
    .orderBy(asc(photoFrames.position), asc(photoFrames.zIndex), asc(photoFrames.id));

  const frameIds = frames.map((frame) => frame.id);
  const conditions = [eq(textElements.pageId, pageId)];
  if (frameIds.length > 0) {
    conditions.push(inArray(textElements.frameId, frameIds));
  }
  const texts = await executor
    .select()
    .from(textElements)
    .where(or(...conditions))
    .orderBy(asc(textElements.createdAt), asc(textElements.id));

  return toPageDetail(
    page,
    project ?? { pageWidthMm: page.pageWidthMm ?? 0, pageHeightMm: page.pageHeightMm ?? 0 },
    frames,
    texts,
  );
}

// --------------------------------------------------------------------------
// Records accepted by the repository
// --------------------------------------------------------------------------

export interface FrameWriteInput {
  assetId?: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  photoWidthMm?: number | null;
  photoHeightMm?: number | null;
  paddingMm?: number;
  fit?: 'cover' | 'contain';
  border?: unknown;
  background?: unknown;
  /** Validated `EditRecipeV1`; null/undefined persists SQL NULL. */
  recipe?: unknown;
  zIndex?: number;
  locked?: boolean;
}

export interface TemplatePayload {
  slug: string;
  pageWidthMm: number;
  pageHeightMm: number;
  frames: readonly FrameWriteInput[];
}

export interface CreateAlbumRecord {
  album: typeof albumProjects.$inferInsert;
  template: TemplatePayload | null;
}

export interface UpdateAlbumRecord {
  id: string;
  revision: number;
  name?: string;
  description?: string | null;
  status?: AlbumStatus;
  background?: unknown;
  settings?: unknown;
}

export type UpdateAlbumResult =
  | { status: 'updated'; album: AlbumDetail }
  | { status: 'conflict'; currentRevision: number }
  | { status: 'not_found' };

export interface CreatePageRecord {
  projectId: string;
  position?: number;
  name?: string | null;
  template: TemplatePayload | null;
}

export type CreatePageResult =
  { status: 'created'; page: AlbumPageDetail } | { status: 'not_found' };

export interface UpdatePageRecord {
  projectId: string;
  pageId: string;
  name?: string | null;
  background?: unknown;
  template?: TemplatePayload | null;
  templateProvided: boolean;
  frames?: readonly FrameWriteInput[];
  texts?: readonly TextInput[];
}

export type UpdatePageResult =
  { status: 'updated'; page: AlbumPageDetail; albumRevision: number } | { status: 'not_found' };

export type DeletePageResult =
  { status: 'deleted'; albumRevision: number } | { status: 'not_found' };

// --------------------------------------------------------------------------
// Writes
// --------------------------------------------------------------------------

async function insertFrames(
  tx: Transaction,
  pageId: string,
  frames: readonly FrameWriteInput[],
): Promise<void> {
  if (frames.length === 0) {
    return;
  }
  await tx.insert(photoFrames).values(
    frames.map((frame, index) => ({
      id: randomUUID(),
      pageId,
      position: index,
      assetId: frame.assetId ?? null,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      photoWidthMm: frame.photoWidthMm ?? null,
      photoHeightMm: frame.photoHeightMm ?? null,
      paddingMm: frame.paddingMm ?? 0,
      fit: frame.fit ?? 'cover',
      border: jsonOrEmpty(frame.border),
      background: jsonOrEmpty(frame.background),
      recipe: recipeOrNull(frame.recipe),
      zIndex: frame.zIndex ?? 0,
      locked: frame.locked ?? false,
    })),
  );
}

async function insertTexts(
  tx: Transaction,
  pageId: string,
  texts: readonly TextInput[],
): Promise<void> {
  if (texts.length === 0) {
    return;
  }
  await tx.insert(textElements).values(
    texts.map((text) => ({
      id: randomUUID(),
      pageId,
      frameId: null,
      kind: text.kind,
      content: text.content,
      positionX: text.positionX ?? null,
      positionY: text.positionY ?? null,
      width: text.width ?? null,
      height: text.height ?? null,
      alignment: text.alignment ?? 'center',
      typography: jsonOrEmpty(text.typography),
    })),
  );
}

export async function listAlbumSummaries(
  limit: number,
  offset: number,
): Promise<AlbumListResponse> {
  const [rows, totalRows] = await Promise.all([
    db
      .select({ ...albumColumns })
      .from(albumProjects)
      .orderBy(desc(albumProjects.updatedAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(albumProjects),
  ]);

  const ids = rows.map((row) => row.id);
  const countRows =
    ids.length > 0
      ? await db
          .select({ projectId: albumPages.projectId, value: count() })
          .from(albumPages)
          .where(inArray(albumPages.projectId, ids))
          .groupBy(albumPages.projectId)
      : [];
  const pageCounts = new Map(countRows.map((row) => [row.projectId, Number(row.value)]));

  return {
    items: rows.map((row) => toAlbumSummary(row, pageCounts.get(row.id) ?? 0)),
    total: Number(totalRows[0]?.value ?? 0),
  };
}

export async function getAlbumDetail(id: string): Promise<AlbumDetail | null> {
  return loadAlbumDetail(db, id);
}

export async function createAlbum(record: CreateAlbumRecord): Promise<AlbumDetail> {
  return db.transaction(async (tx) => {
    const now = new Date();
    const [album] = await tx
      .insert(albumProjects)
      .values({
        ...record.album,
        createdAt: record.album.createdAt ?? now,
        updatedAt: now,
      })
      .returning();
    if (!album) {
      throw new Error('album insert returned no row');
    }

    if (record.template) {
      const pageId = randomUUID();
      await tx.insert(albumPages).values({
        id: pageId,
        projectId: album.id,
        position: 0,
        name: null,
        pageWidthMm: record.template.pageWidthMm,
        pageHeightMm: record.template.pageHeightMm,
        background: {},
        layout: { templateSlug: record.template.slug, schemaVersion: 1 },
        createdAt: now,
        updatedAt: now,
      });
      await insertFrames(tx, pageId, record.template.frames);
    }

    const detail = await loadAlbumDetail(tx, album.id);
    if (!detail) {
      throw new Error('created album could not be loaded');
    }
    return detail;
  });
}

export async function updateAlbum(record: UpdateAlbumRecord): Promise<UpdateAlbumResult> {
  return db.transaction(async (tx) => {
    const now = new Date();
    const updates: {
      name?: string;
      description?: string | null;
      status?: ProjectStatus;
      background?: JsonObject;
      settings?: JsonObject;
      revision: SQL;
      updatedAt: Date;
    } = {
      revision: sql`${albumProjects.revision} + 1`,
      updatedAt: now,
    };

    if (record.name !== undefined) {
      updates.name = record.name;
    }
    if (record.description !== undefined) {
      updates.description = record.description;
    }
    if (record.status !== undefined) {
      updates.status = API_STATUS_TO_DB[record.status];
    }
    if (record.background !== undefined) {
      updates.background = jsonOrEmpty(record.background);
    }
    if (record.settings !== undefined) {
      updates.settings = jsonOrEmpty(record.settings);
    }

    const [updated] = await tx
      .update(albumProjects)
      .set(updates)
      .where(and(eq(albumProjects.id, record.id), eq(albumProjects.revision, record.revision)))
      .returning({ id: albumProjects.id });

    if (updated) {
      const album = await loadAlbumDetail(tx, record.id);
      if (!album) {
        throw new Error('updated album could not be loaded');
      }
      return { status: 'updated', album };
    }

    const [current] = await tx
      .select({ revision: albumProjects.revision })
      .from(albumProjects)
      .where(eq(albumProjects.id, record.id))
      .limit(1);

    if (!current) {
      return { status: 'not_found' };
    }
    return { status: 'conflict', currentRevision: current.revision };
  });
}

export async function deleteAlbum(id: string): Promise<boolean> {
  const [deleted] = await db
    .delete(albumProjects)
    .where(eq(albumProjects.id, id))
    .returning({ id: albumProjects.id });
  return deleted !== undefined;
}

export async function createPage(record: CreatePageRecord): Promise<CreatePageResult> {
  return db.transaction(async (tx) => {
    const [project] = await tx
      .select()
      .from(albumProjects)
      .where(eq(albumProjects.id, record.projectId))
      .limit(1)
      .for('update');
    if (!project) {
      return { status: 'not_found' };
    }

    const now = new Date();
    const existing = await tx
      .select({ position: albumPages.position })
      .from(albumPages)
      .where(eq(albumPages.projectId, record.projectId))
      .orderBy(asc(albumPages.position));

    const countPages = existing.length;
    const target = Math.min(record.position ?? countPages, countPages);

    // Open a gap at `target` by moving later pages out of the way first; a
    // single UPDATE would violate the (project_id, position) unique index.
    if (target < countPages) {
      await tx
        .update(albumPages)
        .set({ position: sql`${albumPages.position} + 100000` })
        .where(and(eq(albumPages.projectId, record.projectId), gte(albumPages.position, target)));
      await tx
        .update(albumPages)
        .set({ position: sql`${albumPages.position} - 100000 + 1` })
        .where(
          and(
            eq(albumPages.projectId, record.projectId),
            gte(albumPages.position, target + 100000),
          ),
        );
    }

    const pageId = randomUUID();
    await tx.insert(albumPages).values({
      id: pageId,
      projectId: record.projectId,
      position: target,
      name: record.name ?? null,
      pageWidthMm: record.template?.pageWidthMm ?? project.pageWidthMm,
      pageHeightMm: record.template?.pageHeightMm ?? project.pageHeightMm,
      background: {},
      layout: record.template
        ? { templateSlug: record.template.slug, schemaVersion: 1 }
        : { schemaVersion: 1 },
      createdAt: now,
      updatedAt: now,
    });

    if (record.template) {
      await insertFrames(tx, pageId, record.template.frames);
    }

    await tx
      .update(albumProjects)
      .set({ revision: sql`${albumProjects.revision} + 1`, updatedAt: now })
      .where(eq(albumProjects.id, record.projectId));

    const page = await loadPageDetail(tx, pageId);
    if (!page) {
      throw new Error('created page could not be loaded');
    }
    return { status: 'created', page };
  });
}

export async function updatePage(record: UpdatePageRecord): Promise<UpdatePageResult> {
  return db.transaction(async (tx) => {
    const [project] = await tx
      .select()
      .from(albumProjects)
      .where(eq(albumProjects.id, record.projectId))
      .limit(1)
      .for('update');
    if (!project) {
      return { status: 'not_found' };
    }

    const [page] = await tx
      .select()
      .from(albumPages)
      .where(and(eq(albumPages.id, record.pageId), eq(albumPages.projectId, record.projectId)))
      .limit(1)
      .for('update');
    if (!page) {
      return { status: 'not_found' };
    }

    const now = new Date();
    const updates: {
      name?: string | null;
      background?: JsonObject;
      pageWidthMm?: number;
      pageHeightMm?: number;
      layout?: JsonObject;
      updatedAt: Date;
    } = { updatedAt: now };

    if (record.name !== undefined) {
      updates.name = record.name;
    }
    if (record.background !== undefined) {
      updates.background = jsonOrEmpty(record.background);
    }
    if (record.templateProvided) {
      if (record.template) {
        updates.layout = { templateSlug: record.template.slug, schemaVersion: 1 };
        updates.pageWidthMm = record.template.pageWidthMm;
        updates.pageHeightMm = record.template.pageHeightMm;
      } else {
        updates.layout = { schemaVersion: 1 };
      }
    }

    await tx.update(albumPages).set(updates).where(eq(albumPages.id, record.pageId));

    // Explicit frames win over a template's frames. A template without explicit
    // frames replaces the page geometry and frames but keeps page-level texts.
    let framesToWrite: readonly FrameWriteInput[] | null = null;
    if (record.frames !== undefined) {
      framesToWrite = record.frames;
    } else if (record.template) {
      framesToWrite = record.template.frames;
    }

    if (framesToWrite !== null) {
      let nextFrames = framesToWrite;
      if (record.frames === undefined && record.template) {
        // A template swap keeps the photographs already placed on this page.
        // They are reassigned by frame order; surplus template frames stay empty.
        const existing = await tx
          .select({ assetId: photoFrames.assetId })
          .from(photoFrames)
          .where(eq(photoFrames.pageId, record.pageId))
          .orderBy(asc(photoFrames.position));
        nextFrames = mergeTemplateFramesWithAssets(
          framesToWrite,
          existing.map((frame) => frame.assetId),
        ).map((frame) => ({
          ...frame,
          // A template swap changes the frame geometry, so any stored crop /
          // rotation / look no longer describes this opening: reset the recipe
          // explicitly instead of carrying a stale edit onto the new frame.
          recipe: null,
        }));
      }
      await tx.delete(photoFrames).where(eq(photoFrames.pageId, record.pageId));
      await insertFrames(tx, record.pageId, nextFrames);
    }

    if (record.texts !== undefined) {
      await tx.delete(textElements).where(eq(textElements.pageId, record.pageId));
      await insertTexts(tx, record.pageId, record.texts);
    }

    const [updatedProject] = await tx
      .update(albumProjects)
      .set({ revision: sql`${albumProjects.revision} + 1`, updatedAt: now })
      .where(eq(albumProjects.id, record.projectId))
      .returning({ revision: albumProjects.revision });

    const detail = await loadPageDetail(tx, record.pageId);
    if (!detail) {
      throw new Error('updated page could not be loaded');
    }
    return {
      status: 'updated',
      page: detail,
      albumRevision: updatedProject?.revision ?? project.revision + 1,
    };
  });
}

export async function deletePage(projectId: string, pageId: string): Promise<DeletePageResult> {
  return db.transaction(async (tx) => {
    const [project] = await tx
      .select()
      .from(albumProjects)
      .where(eq(albumProjects.id, projectId))
      .limit(1)
      .for('update');
    if (!project) {
      return { status: 'not_found' };
    }

    const [deleted] = await tx
      .delete(albumPages)
      .where(and(eq(albumPages.id, pageId), eq(albumPages.projectId, projectId)))
      .returning({ id: albumPages.id });
    if (!deleted) {
      return { status: 'not_found' };
    }

    // Renumber remaining pages contiguously. The temporary offset avoids
    // collisions with the (project_id, position) unique index.
    await tx
      .update(albumPages)
      .set({ position: sql`${albumPages.position} + 100000` })
      .where(eq(albumPages.projectId, projectId));
    const remaining = await tx
      .select({ id: albumPages.id })
      .from(albumPages)
      .where(eq(albumPages.projectId, projectId))
      .orderBy(asc(albumPages.position));
    for (const [index, page] of remaining.entries()) {
      await tx.update(albumPages).set({ position: index }).where(eq(albumPages.id, page.id));
    }

    const now = new Date();
    const [updatedProject] = await tx
      .update(albumProjects)
      .set({ revision: sql`${albumProjects.revision} + 1`, updatedAt: now })
      .where(eq(albumProjects.id, projectId))
      .returning({ revision: albumProjects.revision });

    return {
      status: 'deleted',
      albumRevision: updatedProject?.revision ?? project.revision + 1,
    };
  });
}
