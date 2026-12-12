import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

/**
 * AlbumForge relational schema.
 *
 * Invariants:
 * - originals are immutable (`photo_assets` never stores edited pixels);
 * - edits are recipes (`photo_transformations`) referenced by frames;
 * - layouts are normalized geometry plus versioned JSON documents;
 * - AI results are cached separately in `ai_analyses`;
 * - large binaries live in object storage, never in PostgreSQL.
 *
 * JSON documents carry `schemaVersion` fields so they can be migrated without
 * rewriting the relational schema. Enumerations are stored as VARCHAR with
 * database-level CHECK constraints (reviewable migrations, easy to extend).
 */

export type JsonObject = Record<string, unknown>;

export const projectStatusValues = ['draft', 'active', 'ready', 'archived'] as const;
export const orientationValues = ['portrait', 'landscape', 'square'] as const;
export const assetSourceTypeValues = ['filesystem', 'upload', 's3', 'external'] as const;
export const layoutCategoryValues = [
  'grid',
  'mixed',
  'feature',
  'freeform',
  'blank',
  'custom',
] as const;
export const textKindValues = ['caption', 'date', 'description', 'title', 'free'] as const;
export const textSourceValues = ['manual', 'exif', 'ai'] as const;
export const textAlignmentValues = ['left', 'center', 'right'] as const;
export const frameFitValues = ['cover', 'contain'] as const;
export const aiAnalysisKindValues = [
  'understanding',
  'subjects',
  'crop',
  'rotation',
  'caption',
  'ocr',
  'grouping',
] as const;
export const aiAnalysisStatusValues = ['pending', 'running', 'succeeded', 'failed'] as const;
export const videoAnalysisStatusValues = [
  'pending',
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
] as const;
export const exportFormatValues = ['pdf', 'images'] as const;
export const exportStatusValues = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
] as const;

export type ProjectStatus = (typeof projectStatusValues)[number];
export type Orientation = (typeof orientationValues)[number];
export type LayoutCategory = (typeof layoutCategoryValues)[number];

function timestamps() {
  return {
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  };
}

function jsonObject(name: string) {
  return jsonb(name).$type<JsonObject>().notNull().default({});
}

/**
 * Nullable JSON document.
 *
 * `jsonObject` above always stores `{}`; some documents need "not set" to be
 * distinguishable from "empty", so they use this instead and keep `null`.
 */
function nullableJsonObject(name: string) {
  return jsonb(name).$type<JsonObject>();
}

/** Build an `IN (...)` check from compile-time constants. */
function inList(column: AnyPgColumn, values: readonly string[]) {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

// --------------------------------------------------------------------------
// Templates
// --------------------------------------------------------------------------

export const layoutTemplates = pgTable(
  'layout_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    description: text('description'),
    category: text('category', { enum: layoutCategoryValues }).notNull().default('grid'),
    orientation: text('orientation', { enum: orientationValues }).notNull().default('portrait'),
    pageWidthMm: doublePrecision('page_width_mm').notNull(),
    pageHeightMm: doublePrecision('page_height_mm').notNull(),
    /** Versioned template document; see docs/print-spec.md. */
    definition: jsonObject('definition'),
    isBuiltin: boolean('is_builtin').notNull().default(false),
    version: integer('version').notNull().default(1),
    schemaVersion: integer('schema_version').notNull().default(1),
    ...timestamps(),
  },
  (table) => [
    check('ck_layout_templates_page_width_positive', sql`${table.pageWidthMm} > 0`),
    check('ck_layout_templates_page_height_positive', sql`${table.pageHeightMm} > 0`),
    check('ck_layout_templates_version_positive', sql`${table.version} >= 1`),
    check('ck_layout_templates_schema_version_positive', sql`${table.schemaVersion} >= 1`),
    check('ck_layout_templates_category', inList(table.category, layoutCategoryValues)),
    check('ck_layout_templates_orientation', inList(table.orientation, orientationValues)),
  ],
);

// --------------------------------------------------------------------------
// Projects and pages
// --------------------------------------------------------------------------

export const albumProjects = pgTable(
  'album_projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description'),
    status: text('status', { enum: projectStatusValues }).notNull().default('draft'),
    orientation: text('orientation', { enum: orientationValues }).notNull().default('portrait'),
    pageWidthMm: doublePrecision('page_width_mm').notNull().default(210),
    pageHeightMm: doublePrecision('page_height_mm').notNull().default(297),
    dpi: integer('dpi').notNull().default(300),
    bleedMm: doublePrecision('bleed_mm').notNull().default(3),
    safeMarginMm: doublePrecision('safe_margin_mm').notNull().default(5),
    background: jsonObject('background'),
    settings: jsonObject('settings'),
    schemaVersion: integer('schema_version').notNull().default(1),
    /** Incremented on each save; used for optimistic concurrency control. */
    revision: integer('revision').notNull().default(1),
    ...timestamps(),
  },
  (table) => [
    check('ck_album_projects_page_width_positive', sql`${table.pageWidthMm} > 0`),
    check('ck_album_projects_page_height_positive', sql`${table.pageHeightMm} > 0`),
    check('ck_album_projects_dpi_positive', sql`${table.dpi} > 0`),
    check('ck_album_projects_bleed_non_negative', sql`${table.bleedMm} >= 0`),
    check('ck_album_projects_safe_margin_non_negative', sql`${table.safeMarginMm} >= 0`),
    check('ck_album_projects_schema_version_positive', sql`${table.schemaVersion} >= 1`),
    check('ck_album_projects_revision_positive', sql`${table.revision} >= 1`),
    check('ck_album_projects_status', inList(table.status, projectStatusValues)),
    check('ck_album_projects_orientation', inList(table.orientation, orientationValues)),
  ],
);

export const albumPages = pgTable(
  'album_pages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => albumProjects.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    name: text('name'),
    templateId: uuid('template_id').references(() => layoutTemplates.id, {
      onDelete: 'set null',
    }),
    pageWidthMm: doublePrecision('page_width_mm'),
    pageHeightMm: doublePrecision('page_height_mm'),
    background: jsonObject('background'),
    layout: jsonObject('layout'),
    schemaVersion: integer('schema_version').notNull().default(1),
    ...timestamps(),
  },
  (table) => [
    index('ix_album_pages_project_id').on(table.projectId),
    uniqueIndex('uq_album_pages_project_position').on(table.projectId, table.position),
    check('ck_album_pages_position_non_negative', sql`${table.position} >= 0`),
    check(
      'ck_album_pages_page_width_positive',
      sql`${table.pageWidthMm} is null or ${table.pageWidthMm} > 0`,
    ),
    check(
      'ck_album_pages_page_height_positive',
      sql`${table.pageHeightMm} is null or ${table.pageHeightMm} > 0`,
    ),
    check('ck_album_pages_schema_version_positive', sql`${table.schemaVersion} >= 1`),
  ],
);

// --------------------------------------------------------------------------
// Photo library
// --------------------------------------------------------------------------

export const photoAssets = pgTable(
  'photo_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storageBackend: text('storage_backend').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }).notNull(),
    widthPx: integer('width_px'),
    heightPx: integer('height_px'),
    /** sha256 used for duplicate detection; duplicates are reported, not silently dropped. */
    checksumSha256: text('checksum_sha256').notNull(),
    sourceType: text('source_type', { enum: assetSourceTypeValues }).notNull().default('upload'),
    sourceRef: jsonb('source_ref').$type<JsonObject>(),
    thumbnailKey: text('thumbnail_key'),
    previewKey: text('preview_key'),
    importedAt: timestamp('imported_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
    ...timestamps(),
  },
  (table) => [
    index('ix_photo_assets_imported_at').on(table.importedAt),
    index('ix_photo_assets_checksum').on(table.checksumSha256),
    check('ck_photo_assets_file_size_non_negative', sql`${table.fileSizeBytes} >= 0`),
    check('ck_photo_assets_width_positive', sql`${table.widthPx} is null or ${table.widthPx} > 0`),
    check(
      'ck_photo_assets_height_positive',
      sql`${table.heightPx} is null or ${table.heightPx} > 0`,
    ),
    check('ck_photo_assets_source_type', inList(table.sourceType, assetSourceTypeValues)),
  ],
);

export const videoAssets = pgTable(
  'video_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storageBackend: text('storage_backend').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }).notNull(),
    checksumSha256: text('checksum_sha256').notNull(),
    sourceType: text('source_type', { enum: assetSourceTypeValues }).notNull().default('upload'),
    sourceRef: jsonb('source_ref').$type<JsonObject>(),
    durationMs: integer('duration_ms').notNull(),
    widthPx: integer('width_px'),
    heightPx: integer('height_px'),
    fps: doublePrecision('fps'),
    codec: text('codec'),
    rotation: integer('rotation').notNull().default(0),
    hasAudio: boolean('has_audio').notNull().default(false),
    posterKey: text('poster_key'),
    analysisStatus: text('analysis_status', { enum: videoAnalysisStatusValues })
      .notNull()
      .default('pending'),
    analysisProgress: integer('analysis_progress').notNull().default(0),
    analysisStage: text('analysis_stage'),
    analysisError: text('analysis_error'),
    analysisResult: nullableJsonObject('analysis_result'),
    analyzedAt: timestamp('analyzed_at', { withTimezone: true, mode: 'date' }),
    importedAt: timestamp('imported_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
    ...timestamps(),
  },
  (table) => [
    index('ix_video_assets_imported_at').on(table.importedAt),
    index('ix_video_assets_checksum').on(table.checksumSha256),
    index('ix_video_assets_analysis_status').on(table.analysisStatus),
    check('ck_video_assets_file_size_non_negative', sql`${table.fileSizeBytes} >= 0`),
    check('ck_video_assets_duration_non_negative', sql`${table.durationMs} >= 0`),
    check('ck_video_assets_width_positive', sql`${table.widthPx} is null or ${table.widthPx} > 0`),
    check(
      'ck_video_assets_height_positive',
      sql`${table.heightPx} is null or ${table.heightPx} > 0`,
    ),
    check(
      'ck_video_assets_analysis_progress_range',
      sql`${table.analysisProgress} >= 0 and ${table.analysisProgress} <= 100`,
    ),
    check(
      'ck_video_assets_analysis_status',
      inList(table.analysisStatus, videoAnalysisStatusValues),
    ),
    check('ck_video_assets_source_type', inList(table.sourceType, assetSourceTypeValues)),
  ],
);

export const albumProjectAssets = pgTable(
  'album_project_assets',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => albumProjects.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => photoAssets.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    addedAt: timestamp('added_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    ...timestamps(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.assetId] }),
    check('ck_album_project_assets_sort_order_non_negative', sql`${table.sortOrder} >= 0`),
  ],
);

export const aiAnalyses = pgTable(
  'ai_analyses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => photoAssets.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: aiAnalysisKindValues }).notNull(),
    status: text('status', { enum: aiAnalysisStatusValues }).notNull().default('pending'),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull().default('v1'),
    /** Hash of asset content + prompt version + normalized inputs: cache key. */
    inputHash: text('input_hash').notNull(),
    result: jsonb('result').$type<JsonObject>(),
    error: text('error'),
    confidence: doublePrecision('confidence'),
    providerMetadata: jsonObject('provider_metadata'),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    ...timestamps(),
  },
  (table) => [
    index('ix_ai_analyses_asset_kind').on(table.assetId, table.kind),
    index('ix_ai_analyses_status').on(table.status),
    check(
      'ck_ai_analyses_confidence_range',
      sql`${table.confidence} is null or (${table.confidence} >= 0 and ${table.confidence} <= 1)`,
    ),
    check('ck_ai_analyses_kind', inList(table.kind, aiAnalysisKindValues)),
    check('ck_ai_analyses_status', inList(table.status, aiAnalysisStatusValues)),
    // cache key: identical work is not re-billed
    uniqueIndex('uq_ai_analyses_cache_key').on(
      table.assetId,
      table.kind,
      table.inputHash,
      table.provider,
      table.model,
    ),
  ],
);

export const photoMetadata = pgTable(
  'photo_metadata',
  {
    assetId: uuid('asset_id')
      .primaryKey()
      .references(() => photoAssets.id, { onDelete: 'cascade' }),
    /** NULL when EXIF has no usable capture time: AlbumForge never fabricates dates. */
    capturedAt: timestamp('captured_at', { withTimezone: true, mode: 'date' }),
    cameraMake: text('camera_make'),
    cameraModel: text('camera_model'),
    lens: text('lens'),
    orientation: integer('orientation'),
    gpsLatitude: numeric('gps_latitude', { precision: 9, scale: 6 }),
    gpsLongitude: numeric('gps_longitude', { precision: 9, scale: 6 }),
    rawExif: jsonb('raw_exif').$type<JsonObject>(),
    extractedAt: timestamp('extracted_at', { withTimezone: true, mode: 'date' }),
    ...timestamps(),
  },
  (table) => [
    index('ix_photo_metadata_captured_at').on(table.capturedAt),
    check(
      'ck_photo_metadata_orientation',
      sql`${table.orientation} is null or (${table.orientation} >= 1 and ${table.orientation} <= 8)`,
    ),
  ],
);

export const photoTransformations = pgTable(
  'photo_transformations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => photoAssets.id, { onDelete: 'cascade' }),
    cropX: doublePrecision('crop_x').notNull().default(0),
    cropY: doublePrecision('crop_y').notNull().default(0),
    cropWidth: doublePrecision('crop_width').notNull().default(1),
    cropHeight: doublePrecision('crop_height').notNull().default(1),
    rotationDegrees: doublePrecision('rotation_degrees').notNull().default(0),
    flipHorizontal: boolean('flip_horizontal').notNull().default(false),
    flipVertical: boolean('flip_vertical').notNull().default(false),
    zoom: doublePrecision('zoom').notNull().default(1),
    offsetX: doublePrecision('offset_x').notNull().default(0),
    offsetY: doublePrecision('offset_y').notNull().default(0),
    aspectRatio: doublePrecision('aspect_ratio'),
    border: jsonb('border').$type<JsonObject>(),
    isAiGenerated: boolean('is_ai_generated').notNull().default(false),
    aiAnalysisId: uuid('ai_analysis_id').references(() => aiAnalyses.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
  },
  (table) => [
    index('ix_photo_transformations_asset_id').on(table.assetId),
    check(
      'ck_photo_transformations_crop_positive',
      sql`${table.cropX} >= 0 and ${table.cropY} >= 0 and ${table.cropWidth} > 0 and ${table.cropHeight} > 0`,
    ),
    check(
      'ck_photo_transformations_crop_within_image',
      sql`${table.cropX} + ${table.cropWidth} <= 1.000001 and ${table.cropY} + ${table.cropHeight} <= 1.000001`,
    ),
    check('ck_photo_transformations_zoom_positive', sql`${table.zoom} > 0`),
    check(
      'ck_photo_transformations_aspect_ratio_positive',
      sql`${table.aspectRatio} is null or ${table.aspectRatio} > 0`,
    ),
  ],
);

// --------------------------------------------------------------------------
// Page layout
// --------------------------------------------------------------------------

export const photoFrames = pgTable(
  'photo_frames',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pageId: uuid('page_id')
      .notNull()
      .references(() => albumPages.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id').references(() => photoAssets.id, { onDelete: 'set null' }),
    transformationId: uuid('transformation_id').references(() => photoTransformations.id, {
      onDelete: 'set null',
    }),
    position: integer('position').notNull().default(0),
    /** Normalized against the page trim box; independent of screen pixels. */
    x: doublePrecision('x').notNull().default(0),
    y: doublePrecision('y').notNull().default(0),
    width: doublePrecision('width').notNull().default(1),
    height: doublePrecision('height').notNull().default(1),
    photoWidthMm: doublePrecision('photo_width_mm'),
    photoHeightMm: doublePrecision('photo_height_mm'),
    paddingMm: doublePrecision('padding_mm').notNull().default(0),
    fit: text('fit', { enum: frameFitValues }).notNull().default('cover'),
    border: jsonObject('border'),
    background: jsonObject('background'),
    /**
     * Validated `EditRecipeV1` (see src/lib/edit/recipe.ts) for this frame's
     * photograph, or null when the frame uses the asset as-is. Stored as JSONB
     * so the recipe stays opaque to relational queries; validation happens at
     * the API boundary.
     */
    recipe: nullableJsonObject('recipe'),
    zIndex: integer('z_index').notNull().default(0),
    locked: boolean('locked').notNull().default(false),
    ...timestamps(),
  },
  (table) => [
    index('ix_photo_frames_page_position').on(table.pageId, table.position),
    uniqueIndex('uq_photo_frames_page_position').on(table.pageId, table.position),
    check(
      'ck_photo_frames_origin_normalized',
      sql`${table.x} >= 0 and ${table.y} >= 0 and ${table.x} <= 1 and ${table.y} <= 1`,
    ),
    check(
      'ck_photo_frames_size_normalized',
      sql`${table.width} > 0 and ${table.height} > 0 and ${table.width} <= 1 and ${table.height} <= 1`,
    ),
    check(
      'ck_photo_frames_bounds',
      sql`${table.x} + ${table.width} <= 1.000001 and ${table.y} + ${table.height} <= 1.000001`,
    ),
    check(
      'ck_photo_frames_photo_width_positive',
      sql`${table.photoWidthMm} is null or ${table.photoWidthMm} > 0`,
    ),
    check(
      'ck_photo_frames_photo_height_positive',
      sql`${table.photoHeightMm} is null or ${table.photoHeightMm} > 0`,
    ),
    check('ck_photo_frames_padding_non_negative', sql`${table.paddingMm} >= 0`),
    check('ck_photo_frames_z_index_non_negative', sql`${table.zIndex} >= 0`),
  ],
);

export const textElements = pgTable(
  'text_elements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pageId: uuid('page_id').references(() => albumPages.id, { onDelete: 'cascade' }),
    frameId: uuid('frame_id').references(() => photoFrames.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: textKindValues }).notNull().default('caption'),
    content: text('content').notNull().default(''),
    source: text('source', { enum: textSourceValues }).notNull().default('manual'),
    aiAnalysisId: uuid('ai_analysis_id').references(() => aiAnalyses.id, {
      onDelete: 'set null',
    }),
    positionX: doublePrecision('position_x'),
    positionY: doublePrecision('position_y'),
    width: doublePrecision('width'),
    height: doublePrecision('height'),
    alignment: text('alignment', { enum: textAlignmentValues }).notNull().default('center'),
    typography: jsonObject('typography'),
    ...timestamps(),
  },
  (table) => [
    index('ix_text_elements_page_id').on(table.pageId),
    index('ix_text_elements_frame_id').on(table.frameId),
    check(
      'ck_text_elements_exactly_one_parent',
      sql`(${table.pageId} is not null and ${table.frameId} is null) or (${table.pageId} is null and ${table.frameId} is not null)`,
    ),
    check(
      'ck_text_elements_position_x_normalized',
      sql`${table.positionX} is null or (${table.positionX} >= 0 and ${table.positionX} <= 1)`,
    ),
    check(
      'ck_text_elements_position_y_normalized',
      sql`${table.positionY} is null or (${table.positionY} >= 0 and ${table.positionY} <= 1)`,
    ),
    check('ck_text_elements_kind', inList(table.kind, textKindValues)),
    check('ck_text_elements_source', inList(table.source, textSourceValues)),
    check('ck_text_elements_alignment', inList(table.alignment, textAlignmentValues)),
  ],
);

// --------------------------------------------------------------------------
// Export
// --------------------------------------------------------------------------

export const exportJobs = pgTable(
  'export_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => albumProjects.id, { onDelete: 'cascade' }),
    status: text('status', { enum: exportStatusValues }).notNull().default('queued'),
    format: text('format', { enum: exportFormatValues }).notNull().default('pdf'),
    /** Full print specification used for reproducibility. */
    settings: jsonObject('settings'),
    pageRange: jsonb('page_range').$type<number[]>().notNull().default([]),
    outputStorageKey: text('output_storage_key'),
    outputSizeBytes: bigint('output_size_bytes', { mode: 'number' }),
    progress: integer('progress').notNull().default(0),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    ...timestamps(),
  },
  (table) => [
    index('ix_export_jobs_project_status').on(table.projectId, table.status),
    check(
      'ck_export_jobs_progress_range',
      sql`${table.progress} >= 0 and ${table.progress} <= 100`,
    ),
    check('ck_export_jobs_status', inList(table.status, exportStatusValues)),
    check('ck_export_jobs_format', inList(table.format, exportFormatValues)),
  ],
);

/** Durable key/value settings edited from the web UI (e.g. AI gateway). */
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonObject('value'),
  ...timestamps(),
});

export type AlbumProject = typeof albumProjects.$inferSelect;
export type AlbumPage = typeof albumPages.$inferSelect;
export type PhotoAsset = typeof photoAssets.$inferSelect;
export type PhotoMetadata = typeof photoMetadata.$inferSelect;
export type PhotoTransformation = typeof photoTransformations.$inferSelect;
export type PhotoFrame = typeof photoFrames.$inferSelect;
export type LayoutTemplate = typeof layoutTemplates.$inferSelect;
export type TextElement = typeof textElements.$inferSelect;
export type AiAnalysis = typeof aiAnalyses.$inferSelect;
export type ExportJob = typeof exportJobs.$inferSelect;
export type AppSetting = typeof appSettings.$inferSelect;
