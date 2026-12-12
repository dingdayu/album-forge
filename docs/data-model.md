# Data Model

The schema is defined in `src/lib/db/schema.ts` and materialised by the reviewed
SQL migrations `drizzle/0000_overjoyed_diamondback.sql`, `drizzle/0001_rainy_bulldozer.sql`, `drizzle/0002_volatile_outlaw_kid.sql`, `drizzle/0003_frame_recipe.sql`,
`drizzle/0004_video_assets.sql`, `drizzle/0005_app_settings.sql`, and
`drizzle/0006_frame_fit.sql`. They contain **12 tables**
covering templates, projects, pages, assets, selections, metadata,
transformations, frames, text, AI analyses and export jobs.

Design rules:

- Relational columns hold anything that must be queried, constrained or joined.
- Versioned documents (layout composition, typography, export settings) live in
  `jsonb` with a `schemaVersion`.
- Originals are immutable; edits are parameter rows, not pixels.
- Binary content lives in object storage, never in PostgreSQL.
- Enumerations are `text` + database `CHECK` constraints generated from
  TypeScript constant lists, so migrations are reviewable and values can be
  extended deliberately.

## 1. Entity–relationship diagram

```mermaid
erDiagram
  LAYOUT_TEMPLATES ||--o{ ALBUM_PAGES : "instantiated by"
  ALBUM_PROJECTS ||--o{ ALBUM_PAGES : "contains"
  ALBUM_PROJECTS ||--o{ ALBUM_PROJECT_ASSETS : "selects"
  PHOTO_ASSETS ||--o{ ALBUM_PROJECT_ASSETS : "selected in"
  PHOTO_ASSETS ||--o| PHOTO_METADATA : "described by"
  PHOTO_ASSETS ||--o{ AI_ANALYSES : "analysed by"
  PHOTO_ASSETS ||--o{ PHOTO_TRANSFORMATIONS : "edited by"
  PHOTO_ASSETS ||--o{ PHOTO_FRAMES : "placed in"
  AI_ANALYSES ||--o{ PHOTO_TRANSFORMATIONS : "suggests"
  AI_ANALYSES ||--o{ TEXT_ELEMENTS : "suggests"
  ALBUM_PAGES ||--o{ PHOTO_FRAMES : "contains"
  PHOTO_TRANSFORMATIONS ||--o{ PHOTO_FRAMES : "rendered through"
  ALBUM_PAGES ||--o{ TEXT_ELEMENTS : "page-level text"
  PHOTO_FRAMES ||--o{ TEXT_ELEMENTS : "frame-level text"
  ALBUM_PROJECTS ||--o{ EXPORT_JOBS : "exports"

  LAYOUT_TEMPLATES {
    uuid id PK
    text slug UK
    text name
    text category
    text orientation
    double page_width_mm
    double page_height_mm
    jsonb definition
    int version
    int schema_version
  }

  ALBUM_PROJECTS {
    uuid id PK
    text name
    text status
    text orientation
    double page_width_mm
    double page_height_mm
    int dpi
    double bleed_mm
    double safe_margin_mm
    jsonb background
    jsonb settings
    int schema_version
    int revision
  }

  ALBUM_PAGES {
    uuid id PK
    uuid project_id FK
    int position
    uuid template_id FK
    double page_width_mm
    double page_height_mm
    jsonb layout
    int schema_version
  }

  PHOTO_ASSETS {
    uuid id PK
    text storage_backend
    text storage_key UK
    text original_filename
    text mime_type
    bigint file_size_bytes
    int width_px
    int height_px
    text checksum_sha256
    text source_type
    jsonb source_ref
    timestamptz deleted_at
  }

  ALBUM_PROJECT_ASSETS {
    uuid project_id PK
    uuid asset_id PK
    int sort_order
    timestamptz added_at
  }

  PHOTO_METADATA {
    uuid asset_id PK_FK
    timestamptz captured_at
    text camera_make
    text camera_model
    text lens
    int orientation
    numeric gps_latitude
    numeric gps_longitude
    jsonb raw_exif
  }

  PHOTO_TRANSFORMATIONS {
    uuid id PK
    uuid asset_id FK
    double crop_x
    double crop_y
    double crop_width
    double crop_height
    double rotation_degrees
    bool flip_horizontal
    bool flip_vertical
    double zoom
    double offset_x
    double offset_y
    double aspect_ratio
    bool is_ai_generated
    uuid ai_analysis_id FK
  }

  PHOTO_FRAMES {
    uuid id PK
    uuid page_id FK
    uuid asset_id FK
    uuid transformation_id FK
    int position
    double x
    double y
    double width
    double height
    double photo_width_mm
    double photo_height_mm
    double padding_mm
    jsonb border
    int z_index
    bool locked
  }

  TEXT_ELEMENTS {
    uuid id PK
    uuid page_id FK
    uuid frame_id FK
    text kind
    text content
    text source
    uuid ai_analysis_id FK
    double position_x
    double position_y
    double width
    double height
    text alignment
    jsonb typography
  }

  AI_ANALYSES {
    uuid id PK
    uuid asset_id FK
    text kind
    text status
    text provider
    text model
    text prompt_version
    text input_hash
    jsonb result
    text error
    double confidence
    jsonb provider_metadata
  }

  EXPORT_JOBS {
    uuid id PK
    uuid project_id FK
    text status
    text format
    jsonb settings
    jsonb page_range
    text output_storage_key
    bigint output_size_bytes
    int progress
    text error
  }
```

## 2. Tables

Surrogate primary keys are `uuid DEFAULT gen_random_uuid()`.
`photo_metadata` uses `asset_id` as its primary key, and
`album_project_assets` uses a composite `(project_id, asset_id)` key. Tables
carry `created_at` / `updated_at` (`timestamptz`, default `now()`);
`updated_at` is maintained by Drizzle's `$onUpdate`, not by a database trigger.

### `layout_templates`

Reusable print layouts, independent of any album.

| Field                             | Notes                                                                   |
| --------------------------------- | ----------------------------------------------------------------------- |
| `slug`                            | Unique, human-readable identifier                                       |
| `category`                        | `grid`, `mixed`, `feature`, `freeform`, `blank`, `custom`               |
| `orientation`                     | `portrait`, `landscape`, `square`                                       |
| `page_width_mm`, `page_height_mm` | Template **trim** size, both `> 0`                                      |
| `definition`                      | Versioned `TemplateDefinition` JSON (see [print-spec](./print-spec.md)) |
| `is_builtin`                      | Seeded vs user-created                                                  |
| `version`, `schema_version`       | Template revision and document schema, both `>= 1`                      |

### `album_projects`

An album as a production unit.

| Field                             | Notes                                                           |
| --------------------------------- | --------------------------------------------------------------- |
| `name`, `description`             | —                                                               |
| `status`                          | `draft`, `active`, `ready`, `archived`                          |
| `orientation`                     | `portrait`, `landscape`, `square`                               |
| `page_width_mm`, `page_height_mm` | Trim size; defaults `210 × 297` (A4 portrait)                   |
| `dpi`                             | Target render DPI; default `300`, must be `> 0`                 |
| `bleed_mm`, `safe_margin_mm`      | Defaults `3` and `5`, both `>= 0`                               |
| `background`, `settings`          | JSON documents (colour, gutter defaults, future options)        |
| `schema_version`, `revision`      | Document schema and optimistic-concurrency counter, both `>= 1` |

### `album_pages`

| Field                             | Notes                                                  |
| --------------------------------- | ------------------------------------------------------ |
| `project_id`                      | FK → `album_projects`, `ON DELETE CASCADE`             |
| `position`                        | `>= 0`; unique per project `(project_id, position)`    |
| `template_id`                     | Optional FK → `layout_templates`, `ON DELETE SET NULL` |
| `page_width_mm`, `page_height_mm` | Optional per-page override, `> 0` when present         |
| `background`, `layout`            | JSON documents                                         |
| `schema_version`                  | `>= 1`                                                 |

### `photo_assets`

One immutable original binary.

| Field                            | Notes                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `storage_backend`                | Backend that holds the object (`local` / `s3`)                                                 |
| `storage_key`                    | Unique object key, never a host path                                                           |
| `original_filename`, `mime_type` | As imported                                                                                    |
| `file_size_bytes`                | `bigint`, `>= 0`, exposed as a JS number                                                       |
| `width_px`, `height_px`          | Optional until metadata extraction, `> 0` when present                                         |
| `checksum_sha256`                | Duplicate detection; indexed but **not unique** (duplicates are reported, not silently merged) |
| `source_type`                    | `filesystem`, `upload`, `s3`, `external`                                                       |
| `source_ref`                     | JSON provenance (root id, relative path, upload session, …)                                    |
| `thumbnail_key`, `preview_key`   | Derived WebP object keys; NULL until generated; originals are never overwritten                |
| `imported_at`, `deleted_at`      | Soft delete; originals are not edited                                                          |

### `album_project_assets`

Explicit selection and ordering of library assets per project.

| Field                    | Notes                                           |
| ------------------------ | ----------------------------------------------- |
| `project_id`, `asset_id` | Composite primary key; both `ON DELETE CASCADE` |
| `sort_order`             | `>= 0`                                          |
| `added_at`               | When the asset joined the selection             |

### `photo_metadata`

One-to-one EXIF-derived metadata. The row is optional until extraction runs.

| Field                                 | Notes                                                       |
| ------------------------------------- | ----------------------------------------------------------- |
| `asset_id`                            | PK and FK → `photo_assets`, `ON DELETE CASCADE`             |
| `captured_at`                         | **Nullable.** Never fabricated when EXIF has no usable date |
| `camera_make`, `camera_model`, `lens` | Free text                                                   |
| `orientation`                         | EXIF orientation `1..8`, nullable                           |
| `gps_latitude`, `gps_longitude`       | `numeric(9,6)`, nullable; ≈0.11 m resolution                |
| `raw_exif`                            | Original EXIF object for reproducibility/debugging          |
| `extracted_at`                        | When extraction ran                                         |

`imported_at` on the asset and `captured_at` on the metadata are different
facts; the UI must not substitute one for the other.

### `photo_transformations`

A non-destructive edit recipe. Multiple recipes may exist per asset; frames
reference the one they use.

| Field                                           | Notes                                                                                   |
| ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| `asset_id`                                      | FK → `photo_assets`, `ON DELETE CASCADE`                                                |
| `crop_x`, `crop_y`, `crop_width`, `crop_height` | Normalized to the original; `x,y >= 0`, `w,h > 0`, `x+w <= 1.000001`, `y+h <= 1.000001` |
| `rotation_degrees`                              | Degrees; no DB range check (normalise in the transform module)                          |
| `flip_horizontal`, `flip_vertical`              | Booleans                                                                                |
| `zoom`                                          | `> 0`, default `1`                                                                      |
| `offset_x`, `offset_y`                          | Pan offsets; no DB range check                                                          |
| `aspect_ratio`                                  | Optional target ratio, `> 0` when present                                               |
| `border`                                        | JSON border recipe                                                                      |
| `is_ai_generated`, `ai_analysis_id`             | Provenance of AI-suggested edits; FK `ON DELETE SET NULL`                               |

### `photo_frames`

Placement of an asset on a page. Geometry is resolution-independent.

| Field                               | Notes                                                       |
| ----------------------------------- | ----------------------------------------------------------- |
| `page_id`                           | FK → `album_pages`, `ON DELETE CASCADE`                     |
| `asset_id`                          | Optional FK → `photo_assets`, `ON DELETE SET NULL`          |
| `transformation_id`                 | Optional FK → `photo_transformations`, `ON DELETE SET NULL` |
| `position`                          | `>= 0`; unique per page `(page_id, position)`               |
| `x`, `y`                            | Normalized `0..1` against the page **trim** box             |
| `width`, `height`                   | Normalized `(0..1]` against the trim box                    |
| `photo_width_mm`, `photo_height_mm` | Explicit printed photo size, `> 0` when present             |
| `padding_mm`                        | `>= 0`                                                      |
| `border`, `background`              | JSON styling                                                |
| `recipe`                            | Nullable JSONB `EditRecipeV1` (crop/rotation/flip/look)     |
| `z_index`                           | `>= 0`                                                      |
| `locked`                            | Prevent accidental moves in the editor                      |

### `text_elements`

Caption/date/description/title/free text attached to **either** a page or a
frame.

| Field                      | Notes                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| `page_id`, `frame_id`      | Exactly one must be non-null (`ck_text_elements_exactly_one_parent`); both `ON DELETE CASCADE` |
| `kind`                     | `caption`, `date`, `description`, `title`, `free`                                              |
| `content`                  | Text, default `''`                                                                             |
| `source`                   | `manual`, `exif`, `ai`                                                                         |
| `ai_analysis_id`           | Optional provenance, `ON DELETE SET NULL`                                                      |
| `position_x`, `position_y` | Normalized `0..1` when present                                                                 |
| `width`, `height`          | Optional layout box; normalization is an application convention                                |
| `alignment`                | `left`, `center`, `right`                                                                      |
| `typography`               | JSON font/size/colour/spacing document                                                         |

### `ai_analyses`

Append-only cache of model work. Results are separate from edits.

| Field                                 | Notes                                                                         |
| ------------------------------------- | ----------------------------------------------------------------------------- |
| `asset_id`                            | FK → `photo_assets`, `ON DELETE CASCADE`                                      |
| `kind`                                | `understanding`, `subjects`, `crop`, `rotation`, `caption`, `ocr`, `grouping` |
| `status`                              | `pending`, `running`, `succeeded`, `failed`                                   |
| `provider`, `model`, `prompt_version` | Reproducibility                                                               |
| `input_hash`                          | Hash of asset content + prompt version + normalized inputs                    |
| `result`                              | Structured JSON, validated before insert                                      |
| `error`                               | Failure detail                                                                |
| `confidence`                          | `0..1` when present                                                           |
| `provider_metadata`                   | Token counts, latency, raw provider identifiers                               |
| `completed_at`                        | Terminal timestamp                                                            |

Unique index `uq_ai_analyses_cache_key` on
`(asset_id, kind, input_hash, provider, model)`. The current analysis endpoint
writes `kind = understanding`, a validated JSON result, `confidence`, and
provider metadata; batch jobs and other kinds are future work.

### `export_jobs`

Persistent print-export work item.

| Field                                     | Notes                                                   |
| ----------------------------------------- | ------------------------------------------------------- |
| `project_id`                              | FK → `album_projects`, `ON DELETE CASCADE`              |
| `status`                                  | `queued`, `running`, `succeeded`, `failed`, `cancelled` |
| `format`                                  | `pdf`, `images`                                         |
| `settings`                                | Full print specification for reproducibility            |
| `page_range`                              | JSON array of page numbers, default `[]` (all)          |
| `output_storage_key`, `output_size_bytes` | Result location/size                                    |
| `progress`                                | `0..100`                                                |
| `error`                                   | Failure detail                                          |
| `started_at`, `completed_at`              | Execution window                                        |

### `app_settings`

Durable key/value JSON settings edited from the web UI. The AI gateway uses the
`ai` key; values stored here override the corresponding `AI_*` environment
defaults. The API key is stored but never returned by the API.

| Field        | Notes                        |
| ------------ | ---------------------------- |
| `key`        | Primary key (currently `ai`) |
| `value`      | JSON document                |
| `created_at` | Creation timestamp           |
| `updated_at` | Last update timestamp        |

## 3. Invariants

1. **One project → ordered pages.** `(project_id, position)` is unique; deleting
   a project cascades to pages.
2. **One page → ordered frames.** `(page_id, position)` is unique; deleting a
   page cascades to frames and page-level text.
3. **Text has exactly one parent.** A text element belongs to a page or a frame,
   never both and never neither.
4. **Crops stay inside the image.** Database `CHECK` constraints enforce
   `0 <= x,y`, `w,h > 0`, `x+w <= 1.000001`, `y+h <= 1.000001`.
5. **Frame geometry is normalized.** `x,y ∈ [0,1]`, `w,h ∈ (0,1]`. The database
   does **not** enforce `x+w <= 1` / `y+h <= 1`; the layout service must.
6. **Positive physical values.** Page dimensions, DPI, photo dimensions,
   padding, zoom, aspect ratio and progress are constrained where applicable.
7. **Bounded ranges.** `confidence ∈ [0,1]`, `progress ∈ [0,100]`,
   `orientation ∈ [1,8]`.
8. **Unique identities.** Template `slug`, asset `storage_key` and page/frame
   positions are unique; AI cache keys are unique.
9. **Referential behaviour.** Owned data (pages, frames, metadata, analyses,
   transformations, selection rows, exports) cascades with its parent. Loose
   references (`template_id`, `asset_id` on frames, `transformation_id`,
   `ai_analysis_id`) become `NULL` so a deleted template or asset never destroys
   a page.
10. **Nothing binary in the database.** Only storage keys and computed metadata.

## 4. Units and coordinates

| Value            | Unit              | Reference frame                                                 | Column(s)                               |
| ---------------- | ----------------- | --------------------------------------------------------------- | --------------------------------------- |
| Page size        | millimetres       | Trim box                                                        | `page_width_mm`, `page_height_mm`       |
| Bleed            | millimetres       | Outside trim                                                    | `bleed_mm`                              |
| Safe margin      | millimetres       | Inside trim                                                     | `safe_margin_mm`                        |
| Frame geometry   | normalized `0..1` | Page trim box                                                   | `photo_frames.x/y/width/height`         |
| Photo print size | millimetres       | Physical output                                                 | `photo_frames.photo_width_mm/height_mm` |
| Crop             | normalized `0..1` | Original image                                                  | `photo_transformations.crop_*`          |
| Zoom/offset      | dimensionless     | Crop workspace                                                  | `photo_transformations.zoom/offset_*`   |
| Text position    | normalized `0..1` | Page trim box (page-level) or frame box (frame-level), intended | `text_elements.position_x/y`            |
| DPI              | dots per inch     | Output                                                          | `album_projects.dpi`                    |

**Page dimensions are the trim box**, not the media box. The media box used for
printing is `trim + 2 × bleed`; pixels are derived only at render time:

```
px = mm / 25.4 × dpi
```

A frame's pixel rectangle is therefore:

```
framePxX      = x      × pageWidthMm  / 25.4 × dpi
framePxWidth  = width  × pageWidthMm  / 25.4 × dpi
```

Frame placement and physical photo size are deliberately separate. A frame can
occupy 40 % of a page while the photo inside it is a 4 × 6 inch print; the frame
defines layout space, `photo_*_mm` defines the printed photograph. See
[print-spec](./print-spec.md) for the full composition rules.

## 5. Project revision and optimistic concurrency

`album_projects.revision` starts at `1` and is the concurrency token. The
intended write pattern (Phase 3) is:

```sql
UPDATE album_projects
SET name = $1,
    revision = revision + 1,
    updated_at = now()
WHERE id = $2
  AND revision = $3
RETURNING revision;
```

- Zero rows returned means the client held a stale revision → respond `409`
  with the current revision so the UI can reload or merge.
- Any change to pages, frames, text or selection **must bump the project
  revision in the same transaction**, otherwise two editors can silently
  overwrite each other's page composition.
- The API does not yet expose project writes, so no code currently performs this
  update.

## 6. JSON documents and schema versions

| Column                              | Document                                      | Version storage                                                |
| ----------------------------------- | --------------------------------------------- | -------------------------------------------------------------- |
| `layout_templates.definition`       | `TemplateDefinition` (page, frames, defaults) | `layout_templates.schema_version` + `definition.schemaVersion` |
| `album_projects.background`         | Page background recipe                        | `album_projects.schema_version`                                |
| `album_projects.settings`           | Gutter/export/editor defaults                 | `album_projects.schema_version`                                |
| `album_pages.background`            | Per-page background                           | `album_pages.schema_version`                                   |
| `album_pages.layout`                | Composition snapshot / page-level layout data | `album_pages.schema_version`                                   |
| `photo_frames.border`, `background` | Styling recipes                               | parent project/page version                                    |
| `text_elements.typography`          | Font and spacing document                     | parent project/page version                                    |
| `ai_analyses.result`                | Structured model output                       | `prompt_version` + code schema                                 |
| `export_jobs.settings`              | Full print specification                      | export job is immutable once run                               |

Strategy:

1. Every versioned document **must** carry `schemaVersion` as an integer inside
   the JSON; tables that version a whole record also carry a `schema_version`
   column.
2. Readers upcast older documents in application code (`v1 → v2 → current`)
   before use. Writers always emit the current version.
3. An unknown **newer** version is refused rather than silently interpreted.
4. JSONB is not validated by PostgreSQL. Zod schemas (or equivalent) must
   validate before write and after read; this validation layer is not built yet.
5. Additive fields are preferred. Removing or renaming a field requires a
   version bump and a backfill migration.

## 7. Immutability, transformations and AI cache

- `photo_assets` identifies an original object by `storage_key` and
  `checksum_sha256`. No route rewrites that object.
- `photo_transformations` is the edit graph. A frame points at one
  transformation; the same asset can have several recipes (e.g. a tight crop
  and a full-frame version) without duplicating bytes.
- Soft delete uses `photo_assets.deleted_at`. Hard deletion must first check
  references and then remove the storage object; no deletion endpoint exists
  yet.
- AI results live in `ai_analyses`, not in transformations. A user-accepted
  suggestion creates a transformation with `is_ai_generated = true` and
  `ai_analysis_id` set.
- Cache identity is `(asset_id, kind, input_hash, provider, model)`. Because
  `status` is not part of the unique key, a failed analysis occupies the cache
  slot; retries must update that row (or use a new `input_hash`/prompt version)
  rather than insert a duplicate.

## 8. Migration strategy

The application **never creates or alters tables at runtime**.

1. Change `src/lib/db/schema.ts`.
2. Run `npm run db:generate` (Drizzle Kit, `strict: true`) to produce a new
   `drizzle/NNNN_name.sql` plus `drizzle/meta` snapshot.
3. Review the SQL by hand: check locks, defaults, backfills, constraint names
   and data loss. Edit the generated SQL if necessary and commit it.
4. Run `npm run db:migrate` (`scripts/migrate.mjs`) against a real database.
   The runner loads `.env.local` then `.env`, uses one connection, applies
   pending files in order and records them in `drizzle.__drizzle_migrations`.
5. Deploy the same committed SQL as a deploy step. The app process never
   applies DDL; the container entrypoint explicitly runs `scripts/migrate.mjs`
   before `server.js`.

**Expand / contract** for breaking changes:

1. Expand: add nullable columns/tables, dual-write, backfill in batches.
2. Migrate: switch reads to the new shape; keep old reads working.
3. Contract: add `NOT NULL`/`CHECK` after the backfill, then drop old columns in
   a later release.

Drizzle does not generate down migrations; roll forward with a new migration.
Take a backup before destructive DDL. Adding an enum value means editing the
TypeScript constant list **and** generating a migration that replaces the
`CHECK` constraint.

Current state: migrations `0000_overjoyed_diamondback`, `0001_rainy_bulldozer`,
`0002_volatile_outlaw_kid`, `0003_frame_recipe`, `0004_video_assets` and
`0005_app_settings` and `0006_frame_fit` define all 12 tables,
foreign keys, indexes and `CHECK` constraints.

## 9. Metadata conventions

- `captured_at` is nullable and is populated only from a usable EXIF capture
  timestamp. It is **never fabricated** from file mtime, import time, or
  filename. A missing capture date is displayed as unknown and may be sorted
  last.
- `imported_at` records ingestion and is always present.
- GPS uses `numeric(9,6)` rather than floating point so coordinates round-trip
  predictably; it is nullable and never estimated.
- `raw_exif` preserves the source payload; derived columns may be re-extracted
  without re-importing the original.
- EXIF orientation is metadata. Pixel orientation is normalised by the image
  pipeline and must be applied consistently before crop coordinates are stored.
