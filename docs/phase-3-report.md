# Phase 3 report — Album Designer increment

Date: **2026-12-02** · Version `0.1.0`

This increment turns the Phase 2 library into a printable album workflow and a
deterministic edit/proof foundation. The shared contracts are in
[phase-3-plan.md](./phase-3-plan.md); current capability status is in
[capability-report.md](./capability-report.md).

## Delivered

### 1. Edit pipeline

- `GET /api/v1/assets/{id}/proxy`: cached 2560 px sRGB WebP, generated lazily
  from the original.
- `EditRecipeV1`: normalized crop, rotation, flips, preset + explicit look
  parameters.
- `POST /api/v1/assets/{id}/proof`: JPEG rendered from the original.
- `POST /api/v1/assets/{id}/proof/report`: CIEDE2000 mean/p95/max and aspect
  delta, compared against the proxy at a small sample size.
- CIEDE2000 implementation fixed for the dark-colour linear Lab segment, with
  regression tests.
- `photo_frames.recipe` stores a nullable `EditRecipeV1` (migration
  `0003_frame_recipe`); page PATCH validates it and template swaps clear stale
  recipes.

### 2. Frame editor

- Photo editor dialog on the selected frame: WebGL2 preview over the proxy,
  Canvas2D rotation/flip/crop geometry, look shader, CSS-filter fallback.
- Rotation 0/90/180/270, flip H/V, fit-to-frame, crop sliders, preset and
  exposure/contrast/saturation/temperature/tint/sharpen sliders.
- Saved recipes are rendered on the page canvas with exact crop/rotation/flip
  geometry and an approximate look; proofs use the frame recipe and remain
  authoritative.

### 3. Smart Enhance v1

- AI analysis contract v2 adds `scene`, `recommended_look` and `face_count`.
- Prompt v2 recommends a look preset and modest adjustments, protects faces and
  subjects, and keeps crop advice normative only.
- Photo editor **Suggest look** calls `/analyze`, shows scene/faces/confidence,
  and applies the look; a suggested crop is applied only when rotation and
  flips are neutral.
- Designer **Smart Enhance** analyzes every photo on the page with bounded
  concurrency and opens a review list; the user selects frames and applies the
  recipes in one undoable page change.
- Template/recipe rules are unchanged: originals are immutable and every
  suggestion requires acceptance.

### 4. Runtime capabilities

- `GET /api/v1/system/capabilities`: runtime, sharp/libvips, formats, detected
  accelerators, selected backend and reason.
- NVIDIA (`nvidia-smi`), AMD (ROCm/sysfs), Intel (OpenVINO/sysfs), Apple Silicon
  (CoreML), DirectML note on Windows, CPU fallback.
- `GPU_BACKEND`, `GPU_DEVICE`, `GPU_WORKER_URL`, `GPU_PROBE_TIMEOUT_MS`.
- Detection is cached and never fails the request.

### 5. Albums and layouts

- Project list/create/read/update/delete with `revision` conflict handling.
- Page create/read/delete, contiguous renumbering and transactional layout
  replacement.
- Frame/text replacement in one transaction; page writes bump the project
  revision.
- 8 built-in layouts across A4 portrait/landscape, 12-inch square and 10-inch
  square: grids, feature, mixed, free-form and blank.
- Template slugs stored in `albumPages.layout`; no dependency on seeded rows.

### 6. Designer UI

- `/albums`: searchable project list, create dialog, empty/error/loading states.
- `/albums/[id]`: header toolbar, Assets/Pages/Templates rail, SVG page canvas
  with bleed/safe guides, frame drag/resize, millimetre inspector, filmstrip,
  undo/redo, debounced autosave, template application, proof dialog.
- English and Simplified Chinese copy, localized template names and dates.

## Verification

- `npm test`: **317 tests / 31 files**.
- `npm run format:check`, `npm run lint`, `npm run typecheck`,
  `npm run build`: pass.
- Manual Playwright on the production build (1600×1000 and mobile library):
  - create an album from a 12-inch nine-grid template;
  - add a page, apply an A4 nine-grid template;
  - place a photo, drag a frame, autosave, reload and confirm geometry;
  - open the proof dialog;
  - open the photo editor, proof the current recipe, save, and see the recipe on
    the page canvas;
  - run Smart Enhance on the page, review the recommendation and apply it;
  - run Suggest look in the editor, apply it and save;
  - switch English ↔ 简体中文;
  - no console errors.
- API smoke checks: capabilities, template list, album create/list/detail,
  proxy, proof and report return the documented shapes.
- The photo editor and Smart Enhance were verified in Chromium against a
  restarted PostgreSQL 19 instance, local storage and a local OpenAI-compatible
  mock VLM. WebGL preview rendered; proof reflected the current recipe (mean
  0.45, p95 1.15); batch Smart Enhance analyzed the page, applied a suggestion
  and saved; editor Suggest look applied and saved; no console errors.

## Known limitations

- Max ΔE00 on isolated synthetic-image edge pixels is ~10–11 with a neutral
  recipe; mean/p95 and geometry meet the target. A lossy proxy, resampling and
  edge pixels are the causes; an ICC-managed or perceptual comparator is future
  work.
- A template swap now keeps placed photos and reassigns them by frame order.
  Surplus placements are dropped when the new template has fewer frames.
- Page-canvas look is an approximation; the WebGL editor and server proof are
  the colour reference. Text editing and aspect-ratio presets remain.
- Frame overlap is allowed; snapping/alignment/distribution are not implemented.
- Proxy cache has no cleanup job.
- Production VLM and Docker image execution remain unverified in this
  environment.

## Next increment

1. WebGL2 preview consuming `EditRecipeV1` over the 2560 px proxy.
2. Crop/rotation/look inspector and a proof gate on the selected frame.
3. Smart Enhance v1: scene/look recommendation, face-aware crop, batch review.
4. Preserve photo assignments across template changes.
5. Text elements and page-level typography UI.
