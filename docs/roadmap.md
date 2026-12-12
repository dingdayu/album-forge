# Roadmap

Six phases take AlbumForge from a validated foundation to a production print
studio. Each phase ends with a demonstrable workflow, not just code. Status is
as of **2026-12-02**, with the 2026-12-11 template, text-style and
individual-photo-export increment noted inline.

Legend: `[x]` done · `[~]` partially done / pending verification · `[ ]` not
started.

---

## Phase 1 — Foundation

**Goal.** A running, testable single application with a durable schema, safe
photo-root access, storage abstraction, health APIs and a documented deployment
path.

### Delivered

- [x] Next.js 16.4.6 App Router application with TypeScript strict mode and
      `output: 'standalone'`.
- [x] Astryx 0.7.17 UI with the chocolate dark theme, app shell, sidebar,
      dashboard, library, albums, templates and settings pages.
- [x] Server-only boundary (`server-only`) for env, DB, FS, storage, health and
      logging; shared API types without server imports.
- [x] Validated environment configuration (`zod`) with safe defaults, JSON
      filesystem roots, duplicate-id rejection and S3/AI cross-field checks.
- [x] PostgreSQL schema with **12 tables**, foreign keys, unique indexes and
      `CHECK` constraints; Drizzle migrations `0000_overjoyed_diamondback` + `0001_rainy_bulldozer` (frame bounds).
- [x] Migration runner (`scripts/migrate.mjs`); the app process never issues
      implicit DDL.
- [x] Storage abstraction: local provider (atomic writes, symlink containment)
      and S3-compatible provider (path style, presigned GET/PUT).
- [x] Sandboxed, read-only filesystem browser with root ids, relative paths,
      traversal rejection, realpath containment, symlink hiding, sorting and
      pagination.
- [x] API wrapper with request ids, uniform error envelopes, access logging,
      no-store caching and secret sanitisation.
- [x] Health endpoints: live, ready (DB + storage, 200/503), version, system
      info, filesystem roots and entries.
- [x] Structured pino logging with redaction.
- [x] 361 Vitest tests across API, config, filesystem, storage, image pipeline,
      AI, print, edit recipe/ΔE, albums/templates, capabilities and designer
      geometry
      sandbox, local/S3 storage and print units (61 at Phase 1 sign-off, plus
      4 hardening tests).
- [x] Production build, lint and typecheck pass.
- [x] Core documentation: README, architecture, data model, print spec,
      decisions, API, roadmap, phase report.
- [~] Deployment files (Dockerfile, Compose, `.env.example`, Makefile, CI) are
  present and `docker compose config` validates; stack execution is still
  pending, so Phase 1 is not yet operationally verified.

### Acceptance criteria

| Criterion                                                                       | Status                                                                                          |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `npm run build` succeeds                                                        | Met                                                                                             |
| `npm run lint` and `npm run typecheck` succeed                                  | Met                                                                                             |
| `npm run test` passes all tests                                                 | Met (361/361; 65 at Phase 1 sign-off, 61 at initial foundation)                                 |
| Migration applies to a real PostgreSQL 17 instance                              | Verified during Phase 1 validation (recorded 2026-12-01)                                        |
| `/api/v1/health/live` returns 200 without dependencies                          | Met                                                                                             |
| `/api/v1/health/ready` returns 200 when DB + storage are healthy, 503 otherwise | Met by implementation/tests; depends on running services                                        |
| Filesystem traversal and escaping symlinks are blocked                          | Met (tests)                                                                                     |
| No host path or secret appears in a public response                             | Met by design and tests                                                                         |
| One-command local and Docker startup is documented                              | Local documented; Docker documented; `docker compose config` validates; stack execution pending |

### Key risks

- Deployment assets may drift from the documented commands; verify them in CI.
- Sandbox TOCTOU window (documented) must be closed before untrusted local
  writers exist.
- Astryx beta upgrades can break layout or props.

---

## Phase 2 — Photo Library and Ingestion

**Goal.** Turn configured roots and uploads into a searchable, curated library
without touching originals.

### Planned work

- [~] Upload endpoint: local proxy upload implemented with size/MIME limits;
  S3 presigned PUT and streaming/cancellation remain.
- [x] SHA-256 checksum on ingest; exact duplicates return the existing asset.
- [x] Import from a configured filesystem root: copies into managed storage,
      preserves provenance in `source_ref`, uses `O_NOFOLLOW` on reads.
- [x] EXIF extraction into `photo_metadata`: capture time, camera, lens,
      orientation, GPS; never fabricates missing values.
- [x] Thumbnail and preview generation with `sharp`; derivative keys;
      originals remain byte-identical.
- [~] Content delivery: API proxy for local/S3 with correct MIME/cache
  headers; authenticated/presigned delivery remains.
- [~] Library UI: root browser, responsive grid, upload, multi-select,
  sorting/filtering and duplicate feedback implemented; per-file progress
  and rich duplicate review remain.
- [x] System/Light/Dark appearance with cookie-based SSR persistence and no
      first-paint flash; appearance control in the context bar and Settings.
- [x] English and Simplified Chinese interface with typed message catalogs,
      `Accept-Language` fallback, `<html lang>`, locale-aware dates, and Astryx
      component catalogs via `InternationalizationProvider`.
- [ ] Selection API/UI feeding `album_project_assets` with explicit ordering.
- [ ] Soft delete and an orphan-object cleanup strategy.
- [~] HEIC/AVIF accepted when the sharp/libvips build decodes them; no
  cross-format fixture corpus or automated E2E yet.

### Acceptance criteria

- Import 1,000 mixed JPEG/PNG/HEIC files from a mounted root without altering
  any source file.
- Upload a 100 MB image with progress; the stored object checksum matches the
  client-computed SHA-256.
- Duplicate import is detected and surfaced, not silently discarded.
- Thumbnails render in the library; the original remains byte-identical.
- Traversal, symlink escape, oversized upload and wrong MIME are rejected with
  the standard error envelope.
- EXIF-less files show an unknown capture date and sort deterministically.
- Library operations work with both local and S3 storage.

### Key risks

- HEIC/RAW decode support depends on the `sharp`/libvips build.
- Whole-object buffering in the storage interface will not scale to large
  uploads; streaming must be added before library launch.
- Filesystem import races and permission errors need clear, non-leaking errors.
- Object/row consistency on failed uploads or deletes.
- EXIF orientation mistakes produce sideways crops downstream.

---

## Phase 3 — Project Management and Album Designer

**Goal.** Create an album with physical pages, place photographs in frames and
save/reload a composition reliably. The current increment and its shared API
contracts are fixed in [phase-3-plan.md](./phase-3-plan.md).

### Planned work

- [~] Project CRUD: create, list, read, update and delete implemented; duplicate
  and archive remain.
- [~] Page create/read/delete/reorder-by-renumber and template application
  implemented; page duplication remains.
- [x] Ten code-defined built-in layouts: A4 and 12-inch grids, two
      33 × 33.9 cm nine-grids (even and exact 4-inch), feature, mixed, free-form
      and blank pages, with normalized frame geometry.
- [~] Canvas editor: drag, resize, lock, rubber-band + shift multi-select, move snapping, frame
  alignment/distribution (selected or page), per-frame z-order and millimetre
  inspector implemented; resize snapping remains.
- [x] Frame creation from normalized geometry with explicit `photo_*_mm`.
- [x] Text elements have a designer editor (content, font, size, colour, line
      height, width/height, alignment, delete), canvas drag with edge/centre
      snapping, page alignment, two-axis resize with wrapping, inline
      `**bold**` / `*italic*`, whole-box emphasis, auto-fit font size and z-order;
      per-run colour/size remains.
- [~] Debounced autosave, revision checks and a conflict notice implemented;
  merge UI remains.
- [~] Undo/redo covers frame geometry and asset/lock changes (50 entries);
  text and page operations are not yet in the history.
- [x] Template switching preserves placed photographs by frame order.
- [~] Frame containment is validated on the server; overlap policy and
  safe-area warnings remain.
- [x] Canvas previews pages at true aspect ratio with bleed/safe guides and
      millimetre geometry in the inspector.
- [x] 2560 px sRGB proxy, shared `EditRecipeV1`, server renderer and WebGL2
      browser preview implemented.
- [x] Frame-level recipes persist crop, rotation, flips and look on
      `photo_frames.recipe`; proofs use the frame recipe.
- [x] Smart Enhance v1: scene label, recommended look, validated crop
      recommendation, editor suggestion and per-page batch review.
- [x] Server proof and CIEDE2000/geometry report implemented.

### Acceptance criteria

- Create a multi-page album, place photos, reload, and see identical geometry. **Met** (manual Playwright).
- Two concurrent editors: the stale save receives `409` and no data is lost. **Met at the API level**; the designer reloads the latest page.
- A 4-inch template resolves to explicit mm and renders at the correct aspect. **Met** for built-in A4/12-inch templates.
- Applying a different template preserves existing asset assignments. **Met**: assets are reassigned by frame order; surplus placements are dropped.
- Undo/redo covers at least 50 operations without corrupting state. **Implemented for frame edits**; E2E stress not run.
- Invalid frames (`x+w > 1`) are rejected before persistence. **Met** (API + tests).
- Keyboard navigation and focus are usable in the editor. **Partial**: frames and form controls are focusable; canvas shortcuts are not implemented.
- Smart Enhance never removes the dominant face/subject; every auto crop is
  previewed and can be rejected. **Met for v1**: recommendations are advisory,
  crop geometry is validated, and the batch/editor review requires acceptance.
- Preview vs server proof stays within ΔE00 p95 ≤ 2 and 0.25 px geometry. **p95 and geometry met; isolated max outliers exceed 4.0.**

### Key risks

- Canvas interaction complexity (hit-testing, transforms, zoom) can consume the
  phase; prefer a proven interaction library over bespoke math if needed.
- Optimistic concurrency across child rows is easy to get wrong; bump the
  project revision in the same transaction as every write.
- JSONB layout documents need versioning before the first external template.
- Template proportions remain undecided until the reference layout is supplied.
- Two renderers (browser preview and server print) drift unless every filter is
  in the shared recipe compiler with golden-image tests.
- Scene/look accuracy and face-detail quality need a real family-photo corpus;
  avoid over-smoothing or identity changes.

---

## Phase 4 — Image Editor and AI Assistant

**Goal.** Non-destructive crop/rotate/flip/zoom plus AI suggestions that are
validated, cached and always human-approved.

### Planned work

- [~] Shared recipe engine implements EXIF orientation → rotate → flip → crop →
  fit/clip for preview and proof; free zoom/pan UI and aspect presets
  remain.
- [~] Crop/rotate/flip UI with fit-to-frame implemented; aspect presets and
  safe-area warnings remain.
- [ ] Effective-DPI indicator and low-resolution warnings.
- [x] AI client for OpenAI-compatible/LiteLLM with timeouts, retries,
      structured JSON parsing and AI SDK + Mastra orchestration.
- [x] Zod schemas for AI results and deterministic crop/bbox re-validation.
- [~] Subject regions are returned and validated; canvas advisory boxes and
  crop-conflict UI remain.
- [ ] Caption/date suggestions with `source = 'ai'` provenance.
- [~] Cache reuse via `input_hash` implemented; batch progress/cancellation
  remains.
- [ ] Worker process for long AI batches; web process only enqueues.
- [x] Graceful degradation: 503 when unconfigured, 502 on gateway/validation
      failure; AI analysis is opt-in and never blocks library operations.

### Acceptance criteria

- Editor preview and exported render use the same transformation function and
  produce matching geometry.
- Original bytes remain unchanged after any edit.
- A malformed AI crop (out of bounds, NaN, wrong aspect) is rejected without
  affecting the existing crop.
- Re-running an identical analysis hits the cache and makes no provider call.
- A 100-photo batch reports progress and can be cancelled.
- The UI never auto-applies a crop that excludes a detected subject.
- AI-disabled mode still supports all manual editing.

### Key risks

- Model output drift and prompt changes invalidating caches.
- AI cost/latency and provider rate limits; self-hosted gateway capacity.
- Subject-detection false negatives; never present AI as authoritative.
- Image memory pressure in Node during batch processing.
- Failed cache rows blocking retries unless the retry policy is explicit.

---

## Phase 4.5 — Video moments (v1)

**Goal.** Turn a video into a reviewable set of printable stills and a story page,
without editing or replacing the original video.

### Delivered

- [x] Video detection on the existing upload/import paths, SHA-256 dedupe,
      metadata and poster generation.
- [x] Range-capable streaming (local ranges + S3 ranges) and a video list page.
- [x] Manual async analysis: scene cuts, interval fallback, candidate frames,
      sharpness/exposure/colour scoring, audio peaks and motion peaks.
- [x] Optional AI semantic ranking through the image VLM (fail-open), plus a
      native video-model adapter boundary.
- [x] Candidate review, 2/4/6/9, hero+strip and contact-sheet story layouts;
      timestamp captions rendered in the designer and print output.
- [x] Accepted frames are written to `photo_assets` at the original video
      resolution with `sourceRef.videoId/timestampMs`.
- [x] Batch folder scan/import and selected-video queue with pause, resume,
      cancel and retry-failed.
- [x] Large-video analysis uses a local path or streamed temp file instead of a
      full in-memory buffer.
- [x] Bilingual UI and stage/progress/cancel states.

### Pending (v2/v3)

- [ ] Native video-input model implementation.
- [ ] QR link to the original video.
- [ ] Optional `contain`/custom-fit contact-sheet frames.
- [ ] Durable, multi-worker batch queue if deployment needs it.
- [ ] Cross-page story grouping and “find similar frame”.

---

## Phase 5 — Print Export

**Goal.** Render DPI-accurate, bleed-aware PDF or image output that matches the
editor and is reproducible.

### Planned work

- [x] Page renderer using mm geometry, project DPI and the shared recipe
      engine.
- [x] PDF output: one page per album page with exact media boxes and embedded
      page JPEGs; text is rasterized into the page image (vector fonts remain).
- [x] Image output: per-page JPEG at media size and DPI.
- [x] The media box includes bleed; edge artwork is extended into the bleed and
      optional crop marks are drawn outside the trim box.
- [x] PDF pages set MediaBox, BleedBox and TrimBox.
- [x] Effective-DPI validation and blocking/warning policy.
- [x] Export job lifecycle in `export_jobs`: queued → running → succeeded/
      failed/cancelled, progress, error, page range; PDF and per-photo ZIP
      formats share the queue.
- [x] Worker execution, cancellation, retry and output storage.
- [x] Download endpoint for retained artefacts (authentication remains).
- [x] Multi-worker claim with `FOR UPDATE SKIP LOCKED` and a per-process worker loop.
- [x] Preflight covers missing photos, empty frames, overlap, safe area and low
      DPI; text rendering is implemented. PDF/X preflight remains.
- [x] sRGB ICC is embedded in page JPEGs and the PDF OutputIntent.
- [x] Generic CMYK and XMP PDF/X metadata.
- [ ] FOGRA/GRACoL profiles and PDF/X preflight remain.
- [x] Vector PDF text with embedded bundled fonts.

### Acceptance criteria

- A 20-page A4 album exports as a PDF whose page boxes measure
  `216 × 303 mm` (210 × 297 trim + 3 mm bleed) at the chosen DPI. **v1**
  verified single-page PDF at `612.3 × 858.9 pt` (216 × 303 mm) and 300 DPI
  JPEG output; the 20-page stress case remains.
- Embedded photo pixels meet the target size for a 4R print at 300 DPI
  (1800 × 1200 px).
- Preview and export agree on crop, rotation and placement.
- Page range, cancellation and failure paths are durable and observable.
- Re-running the same settings produces byte-equivalent layout (timestamps may
  differ).
- Export does not exhaust memory on a 100-page album; large jobs are chunked.

### Key risks

- PDF engine fidelity (fonts, transparency, colour).
- Memory spikes from full-page rasters; stream/tile where possible.
- Colour management is a product decision, not just a library choice.
- Storage output growth and cleanup.
- Bleed/safe mistakes are expensive in print; require visual proofing.

---

## Phase 6 — Access Control and Production Hardening

**Goal.** Safe remote/multi-user operation with auditable access, backups and
operational visibility.

### Planned work

- [ ] Authentication: local accounts and/or OIDC; secure sessions.
- [ ] Authorisation: project ownership/sharing, role model, per-root access.
- [ ] CSRF protection for cookie-authenticated mutations.
- [ ] Audit log for imports, edits, AI calls, exports and deletes.
- [ ] Rate limiting and request size limits.
- [ ] Secrets management and rotation guidance.
- [ ] Backup/restore automation for PostgreSQL and object storage; documented
      restore drill.
- [ ] Metrics, tracing, alerting and structured error budgets.
- [ ] RustFS integration tests in CI; S3 presign/CORS coverage.
- [ ] CI pipeline: lint, typecheck, test, build, migration check, container
      build, dependency audit.
- [ ] Astryx upgrade runbook and visual regression suite.
- [ ] Accessibility and responsive-layout audit.
- [ ] Multi-user data-isolation tests.

### Acceptance criteria

- Unauthenticated API requests receive `401`; unauthorised project access
  receives `403` without leaking existence.
- A user cannot read another user's projects, assets or exports.
- Mutations are CSRF-protected and audited.
- A documented restore drill recovers database + objects to a known point.
- CI blocks merges on lint/typecheck/test/build/migration failures.
- Health, readiness, latency and error-rate metrics are visible and alertable.
- Rate limits protect upload, AI and export endpoints.

### Key risks

- Retrofitting ownership onto existing projects and storage keys.
- Session/CSRF mistakes creating account-takeover paths.
- Cross-tenant leakage through presigned URLs or filesystem roots.
- Backup restores that are untested or incomplete (objects vs rows).
- Scope creep: Phase 6 must not silently become a redesign.

---

## Cross-phase risks

| Risk                                           | Impact                      | Mitigation                                                  |
| ---------------------------------------------- | --------------------------- | ----------------------------------------------------------- |
| Inch-size ambiguity / missing reference layout | Wrong physical proportions  | Explicit mm in templates; obtain reference before seeding   |
| Astryx beta API changes                        | UI breakage on upgrade      | Pin 0.7.17, deliberate upgrades, visual checks              |
| Print fidelity (colour, fonts, bleed)          | Unusable output             | Preflight, proofing, colour decision in Phase 5             |
| AI quality/cost                                | Bad crops, unexpected bills | Advisory-only, validation, cache, self-hosted gateway       |
| Filesystem sandbox gaps                        | Data exposure               | Root allow-list, `O_NOFOLLOW`, tests, no absolute paths     |
| Unauthenticated deployment                     | Unauthorised access         | Trusted LAN until Phase 6; reverse-proxy auth interim       |
| Long jobs in web process                       | Timeouts/memory             | Worker boundary from Phase 4 onward                         |
| Schema/JSON drift                              | Corrupt layouts             | `schemaVersion`, Zod validation, expand/contract migrations |

---

## Later — advanced retouch module (low priority)

This is deliberately **after** the album workflow and Smart Enhance.

- [ ] Opt-in advanced tools: makeup, teeth/eye refinement, face/body reshaping,
      sky replacement, generative fill/removal.
- [ ] Separate capability flag and UI surface ("Advanced retouch"); no automatic
      application and no changes to the default print path.
- [ ] Reuse the same non-destructive recipe/provenance model; derived assets
      only, originals untouched.
- [ ] Re-evaluate model licensing (CodeFormer/RVM/AnimeGANv3 excluded), GPU
      worker capacity, and quality/identity safeguards before starting.
