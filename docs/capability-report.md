# AlbumForge Studio — Capability Report

> Audit date: **2026-12-02** · App version `0.1.0` · Phase 3 increment landed.
>
> **2026-12-11 update:** the built-in library is now 10 templates (including the
> 33 × 33.9 cm nine-grid and its exact 4-inch variant), `/templates` is a
> working gallery, text boxes drag, resize on both axes, wrap, clip and snap, support
> inline bold/italic/colour/size and auto-fit, frames rubber-band/shift
> multi-select/align/distribute, text and frames have z-order controls, and individual 4-inch/4R photo prints export as
> a per-frame JPG ZIP synchronously or through a background job.
>
> This replaces the Phase 1/2 capability audit. The Phase 1 foundation is
> recorded in [phase-1-report.md](./phase-1-report.md); Phase 3 contracts are in
> [phase-3-plan.md](./phase-3-plan.md).

## 1. Executive summary

AlbumForge is no longer a library demo. It has a working ingest → curate →
album-design → proof loop:

- **Library**: uploads, root import, SHA-256 duplicate detection, EXIF,
  thumbnails/previews, search/sort/multi-select, lightbox.
- **AI**: Vercel AI SDK + Mastra `photo-analyst`, validated/cached analysis,
  status and connectivity endpoints. Behaviour is verified with a mock
  OpenAI-compatible gateway; a production VLM is not configured.
- **Albums**: project and page CRUD, optimistic concurrency via `revision`,
  built-in physical layouts, transactional page/frame replacement.
- **Designer**: three-pane `Layout` shell, page canvas with bleed/safe guides,
  frame drag/resize, inspector with millimetre geometry, undo/redo,
  revision-safe debounced autosave, filmstrip, asset placement, template
  application.
- **Edit pipeline**: 2560 px sRGB proxy, versioned `EditRecipeV1`, authoritative
  server proof from the original, CIEDE2000 report.
- **Capabilities**: runtime/image summary and accelerator auto-detection with
  `GPU_*` overrides.
- **Platform**: PostgreSQL schema and migrations, local/S3 storage, Docker
  Compose, CI, structured logs, health/readiness.

## 2. Capability matrix

Status: **Implemented** (runs today) · **Foundation** (data/primitive only) ·
**Planned** · **Not started**.

### 2.1 Library and ingest

| Capability                                          | Status      | Evidence                                                      |
| --------------------------------------------------- | ----------- | ------------------------------------------------------------- |
| Browser upload / root import                        | Implemented | `src/lib/assets/service.ts`, `/api/v1/assets/{upload,import}` |
| SHA-256 duplicate detection                         | Implemented | `importPhoto`, `findAssetByChecksum`                          |
| EXIF (capture time, camera, lens, orientation, GPS) | Implemented | `src/lib/assets/image.ts`                                     |
| Thumbnail / preview derivatives                     | Implemented | `sharp`, stored under `derivatives/{assetId}/`                |
| Search, sort, pagination, multi-select              | Implemented | `/api/v1/assets`, `src/features/library/**`                   |
| Deletes, collections, resumable uploads             | Not started | —                                                             |

### 2.2 AI

| Capability                            | Status      | Evidence                                     |
| ------------------------------------- | ----------- | -------------------------------------------- |
| OpenAI-compatible provider via AI SDK | Implemented | `src/lib/ai/provider.ts`                     |
| Mastra `photo-analyst` agent          | Implemented | `src/mastra/**`                              |
| Validated, cached analysis            | Implemented | `/api/v1/assets/{id}/analyze`, `ai_analyses` |
| Scene + look + crop recommendation    | Implemented | `src/lib/ai/schemas.ts` v2, prompt v2        |
| Editor Smart Enhance suggestion       | Implemented | photo editor `Suggest look`                  |
| Batch analysis UI and approval        | Implemented | `smart-enhance-dialog.tsx`, per-frame accept |
| Real production VLM                   | Blocked     | mock gateway only                            |

### 2.3 Albums and designer

| Capability                                | Status      | Evidence                                                 |
| ----------------------------------------- | ----------- | -------------------------------------------------------- |
| Project CRUD + list                       | Implemented | `/api/v1/albums`, `src/lib/albums/**`                    |
| Page create/delete/reorder by renumbering | Implemented | `/api/v1/albums/{id}/pages`                              |
| Template application                      | Implemented | 10 built-in templates, `src/lib/albums/templates.ts`     |
| Template gallery page                     | Implemented | `/templates`, `src/features/albums/template-gallery.tsx` |
| Atomic frame/text replacement             | Implemented | transactional page PATCH                                 |
| Optimistic concurrency                    | Implemented | `revision` compare-and-set, `409 revision_conflict`      |
| Three-pane designer                       | Implemented | `src/features/albums/designer/**`                        |
| Frame drag/resize + inspector             | Implemented | SVG canvas, millimetre inputs                            |
| Undo/redo + debounced autosave            | Implemented | local history + revision-aware save                      |
| Bleed/safe guides                         | Implemented | canvas overlays                                          |
| Text placement/typography UI              | Implemented | drag/resize/wrap/clip, inline styles, auto-fit, z-order  |
| Snapping/alignment/distribution           | Not started | —                                                        |
| Frame overlap validation                  | Not started | DB permits overlap                                       |
| Frame align/distribute toolbar            | Implemented | align to page edges/centre, equal-gap distribution       |
| Custom template editor                    | Not started | built-ins only                                           |

### 2.4 Edit pipeline and proof

| Capability                  | Status      | Evidence                                              |
| --------------------------- | ----------- | ----------------------------------------------------- |
| 2560 px sRGB edit proxy     | Implemented | `src/lib/edit/proxy.ts`, `/api/v1/assets/{id}/proxy`  |
| Versioned shared recipe     | Implemented | `src/lib/edit/recipe.ts`                              |
| Frame recipe persistence    | Implemented | `photo_frames.recipe` (migration 0003)                |
| Deterministic server render | Implemented | `src/lib/edit/render.ts`                              |
| Proof from original pixels  | Implemented | `/api/v1/assets/{id}/proof`                           |
| CIEDE2000 report            | Implemented | `/api/v1/assets/{id}/proof/report`, `delta-e.ts`      |
| Browser WebGL2 preview      | Implemented | `recipe-preview.tsx`, Canvas2D geometry + look shader |
| ICC-managed proof / PDF/X   | Partial     | sRGB/generic CMYK, XMP; preflight pending             |

Measured on the synthetic test asset with a neutral recipe: ΔE00 mean 0.57,
p95 1.47, max 11.46. The p95 target is met; isolated edge pixels exceed the
max target. Treat the max value as a known v1 limitation of lossy proxy and
resampling, not a compliance claim.

### 2.5 Capabilities and acceleration

| Capability                             | Status      | Evidence                                      |
| -------------------------------------- | ----------- | --------------------------------------------- |
| Runtime/image summary                  | Implemented | `/api/v1/system/capabilities`                 |
| NVIDIA / AMD / Intel / Apple detection | Implemented | `src/lib/system/capabilities.ts`              |
| CPU fallback, env override             | Implemented | `GPU_BACKEND`, `GPU_DEVICE`, `GPU_WORKER_URL` |
| Actual GPU execution                   | Not started | detection only                                |

### 2.6 Print and export

| Capability                 | Status      | Evidence                              |
| -------------------------- | ----------- | ------------------------------------- |
| mm/DPI geometry primitives | Implemented | `src/lib/print/units.ts`              |
| Bleed/safe model           | Implemented | project + page fields, canvas guides  |
| 2560 proxy + proof         | Implemented | see 2.4                               |
| Preflight validation       | Implemented | `/api/v1/albums/{id}/validation`      |
| 300 DPI page JPEG          | Implemented | `/pages/{pageId}/render`              |
| PDF assembly               | Implemented | `src/lib/export/pdf.ts`, `pdf-lib`    |
| Crop marks / bleed / boxes | Implemented | edge extend, PDF Media/Bleed/TrimBox  |
| Export jobs                | Implemented | progress, cancel, retry, retention    |
| Text/font rendering        | Implemented | canvas, raster JPEG, vector PDF text  |
| Individual 4-inch/4R JPG   | Implemented | sync ZIP or background `images` job   |
| sRGB ICC / output intent   | Implemented | page JPEG + PDF OutputIntent          |
| CMYK profiles / PDF/X      | Partial     | generic CMYK + XMP; preflight pending |

### 2.7 Platform

| Capability                                               | Status      | Evidence                                           |
| -------------------------------------------------------- | ----------- | -------------------------------------------------- |
| PostgreSQL schema (12 tables, 7 migrations) + migrations | Implemented | `src/lib/db/schema.ts`, `drizzle/**`               |
| Local + S3 storage                                       | Implemented | `src/lib/storage/**`                               |
| Health/readiness/version/info                            | Implemented | `/api/v1/health/**`, `/api/v1/system/**`           |
| Structured logs + request ids                            | Implemented | `src/lib/logger.ts`, `api-route.ts`                |
| Docker Compose + CI                                      | Foundation  | `docker compose config` passes; image not run here |
| Auth / permissions / audit                               | Not started | trusted LAN only                                   |
| Background/export workers                                | Implemented | `export_jobs` worker, progress, cancel, retry      |

### 2.8 Video moments (v1)

| Capability                             | Status       | Evidence                                                     |
| -------------------------------------- | ------------ | ------------------------------------------------------------ |
| Video upload/root import + dedupe      | Implemented  | `/api/v1/assets/{upload,import}`, `src/lib/video/service.ts` |
| ffprobe metadata + poster              | Implemented  | `src/lib/video/probe.ts`                                     |
| Range video streaming                  | Implemented  | local/S3 ranges, `/videos/{id}/stream`                       |
| Manual async analysis                  | Implemented  | in-process job, `video_assets.analysis_*`                    |
| Scene cuts + interval fallback         | Implemented  | ffmpeg `select=gt(scene,...)`                                |
| Candidate frames + quality scoring     | Implemented  | sharp Laplacian/exposure/colour                              |
| Audio + motion peak assistance         | Implemented  | PCM RMS + 4 fps grayscale differences                        |
| AI semantic ranking                    | Implemented  | image-VLM adapter, fail-open, on when AI configured          |
| Native video-input model               | Adapter only | `VIDEO_AI_NATIVE_MODEL`, returns 501                         |
| Candidate review + story layouts       | Implemented  | 2/4/6/9, hero+strip, contact sheet                           |
| Timestamp/caption typography           | Implemented  | Ma Shan Zheng / Smiley Sans, canvas + print overlay          |
| Bundled OFL fonts / Docker fontconfig  | Implemented  | `public/fonts`, `fc-cache` in Dockerfile                     |
| Accepted frames at original resolution | Implemented  | `/videos/{id}/frames` → `photo_assets`                       |
| Batch folder/selected queue            | Implemented  | pause/resume/cancel/retry-failed                             |
| Large-video local path / streaming     | Implemented  | `src/lib/video/source.ts`                                    |
| QR video link                          | Pending (v2) | design approved                                              |

## 3. Verification

- **317 tests in 31 files** (`npm test`), covering API conventions, config,
  filesystem sandbox, local/S3 storage, schema, image pipeline, AI schema,
  print units, edit recipe/render/ΔE, album schemas/templates, capabilities and
  designer geometry.
- `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`
  pass.
- Manual Playwright checks on the production build:
  - create album from a layout, add page, apply template;
  - place a photo, drag a frame, reload and confirm persistence;
  - open the proof dialog (1400×900 proof, geometry 0.0000);
  - open the photo editor, proof the current recipe, save and see it on the page;
  - English and Simplified Chinese, light theme, no console errors.
- The demo instance uses a local mock VLM and a temporary PostgreSQL cluster;
  neither is part of the product deliverable.

## 4. Known gaps and risks

1. **Production VLM not configured.** Only the mock OpenAI-compatible gateway is
   verified.
2. **Proof max ΔE** exceeds the 4.0 target on isolated synthetic-image edge
   pixels; p95 and mean meet the target. A perceptual/edge-aware comparator or
   ICC pipeline is future work.
3. **Page-canvas look is approximate.** Crop/rotation/flip are exact; the canvas
   uses CSS filters for look. The server proof is authoritative.
4. **Frame overlap is allowed.** Snapping/alignment and containment rules are
   not implemented.
5. **Text elements** are supported by the API and schema but have no editor UI.
6. **Docker image was not built/run here** (no daemon); Compose config validates.
7. **No authentication.** Keep the app on a trusted LAN or behind a reverse
   proxy until Phase 6.
8. **Proxy cache is storage-only.** There is no cleanup job yet; deleting an
   asset does not remove all derivatives in this increment.
