# Remaining tasks and current status

Last checked: **2026-12-12**. This file is the working backlog after the video,
font and print-export changes. It separates what is actually implemented from
what still needs a product or print decision.

## 1. Text rendering and typography

### Implemented

- `text_elements` storage and page API (`texts` in `PATCH /pages/{id}`).
- Designer canvas renders page texts (multi-line, left/center/right alignment,
  normalized position/width, `fontSizeMm`, colour, family, line height).
- Print page renderer rasterizes a text overlay above photographs.
- Contact-sheet captions use **Ma Shan Zheng** (brush handwriting), titles use
  **Smiley Sans / 得意黑**, with **LXGW WenKai** as Kai fallback.
- Bundled OFL fonts are served to the browser and installed into the Docker
  runner (`/usr/share/fonts/albumforge`, `fc-cache -f`).
- Export validation no longer warns that text is unrendered.
- Designer text editing UI: add/edit content, font family (Ma Shan Zheng,
  Smiley Sans, LXGW WenKai, sans/serif), size, colour, line height, alignment and
  delete; autosave and undo/redo use the existing page draft.
- Canvas text dragging with edge/centre snapping to the page, safe margin,
  frames and other texts, plus inspector alignment to the page (left/centre/
  right, top/middle/bottom). Frame moves use the same snap targets.
- Text width and height are editable in millimetres and by three resize
  handles. Wrapped lines are shared by the canvas, JPEG proof and vector PDF.
- Inline bold/italic/colour/size markup, whole-box bold/italic, auto-fit font
  size (inline sizes scale with it), inline font family/underline, and
  per-text z-order (front/forward/backward/back).
- Frame rubber-band and shift multi-select, alignment to page edges/centre and
  equal-gap horizontal/vertical distribution over the selection or the page.
- Text resize handles snap to page, margin, frame and text edges. Contact-sheet
  frames default to `contain`; per-frame `cover`/`contain` is editable.
- Per-frame z-order controls.

### Still missing

- Rich text supports inline bold/italic/colour/size/font-family/underline and
  whole-box styles; inline links and other advanced rich-text objects are not
  implemented. Text content is clipped to the text box.
- PDF text is now drawn as **vector text with embedded fonts**; page JPEG
  downloads still contain the raster proof overlay.
- Generic text without a family still falls back to Helvetica/DejaVu; only
  captions/titles use the bundled fonts.
- Browser first load of Ma Shan Zheng is ~5.6 MB; no subsetting/woff2 yet.

Priority: **P1** (inline links and richer rich-text objects are the next steps).

## 2. ICC, CMYK and PDF/X

### Current state

- Page JPEGs and PDFs support **sRGB and generic CMYK**, with matching ICC
  profiles in the JPEGs and PDF `OutputIntent`.
- PDF has MediaBox/BleedBox/TrimBox and **XMP `pdfx:GTS_PDFXVersion="PDF/X-4"`**
  metadata.
- Text is vector PDF text with embedded OFL fonts.
- Still missing: FOGRA39/GRACoL/Japan Color profiles, **preflight validation**
  (veraPDF/Ghostscript), soft-proof ΔE00 and physical proofing. The output is
  XMP/OutputIntent-shaped but **not certified PDF/X-4** until preflight passes.
  See `print-color.md`.

### Required work

1. Profile registry now exposes sRGB/generic CMYK and optional FOGRA39/GRACoL/
   Japan Color files through `ICC_PROFILE_DIR`/`ICC_PROFILE_*`. The files are
   not bundled, so named press profiles remain unavailable until licensed
   copies are mounted.
2. Structural preflight is implemented; veraPDF is auto-detected through
   `VERAPDF_PATH`/PATH and only a pass sets `certifiedPdfX`. Ghostscript
   validation remains optional/future.
3. A generic sRGB-vs-CMYK soft proof now reports CIEDE2000 mean/p95/max.
   Named-profile soft proof and physical proof acceptance remain.
4. Add printer/paper profile registry and reproducibility tests.
5. Add printer-specific marks and physical proof acceptance.

Priority: **P1** for preflight and named CMYK profiles; **P2** for physical-proof
acceptance. Do not claim certified PDF/X until preflight passes.

## 3. `export_jobs` background tasks

### Implemented in this change

- `export_jobs` rows are created for background PDF and per-photo ZIP exports
  and survive process restarts as durable state.
- In-process worker updates queued/running/succeeded/failed/cancelled and
  progress while rendering; cancellation aborts between pages.
- Failed/cancelled jobs can be retried; artifacts are stored under
  `exports/{jobId}/…` and downloaded through `/api/v1/exports/{id}/download`.
- Retention cleanup uses `EXPORT_RETENTION_DAYS` (default 7).
- Export dialog exposes background export, progress, cancel/retry/download and
  recent jobs, plus crop-mark/bleed toggles. Photo jobs use `format: 'images'`
  and download as `application/zip`.

### Still missing

- Running jobs older than `EXPORT_STALE_MINUTES` (default 15) are marked failed on
  worker startup and can be retried. Progress writes double as the heartbeat.
- Progress is page-level (not per-photo); cancellation waits for the current
  page render to finish.
- No PDF/X/ICC conversion inside the worker beyond the sRGB baseline.
- No authentication on the download endpoint.

Priority: **P0/P1 done**.

## 4. Crop marks and bleed artwork

### Implemented in this change

- Bleed artwork is extended from the trim edges with `sharp.extend` `copy`.
- Optional crop marks are drawn in the bleed area, outside the trim box.
- PDF pages now set MediaBox (trim + bleed), BleedBox (full media) and TrimBox
  (finished page).
- Render options `cropMarks` and `bleedArtwork` are available to the sync export,
  background jobs and PDF settings.
- Tests cover mark geometry, bleed extension and PDF boxes.

### Still missing

- Registration marks, colour bars and slug are rendered in the bleed; crop-mark/registration preview in the designer is still missing.
- Done: registration marks, colour bars and album/DPI slug (crop-mark preview still missing).
- Bleed artwork currently repeats edge pixels; photos that do not reach the trim
  edge still leave the page background in the bleed.
- No asymmetric bleed or per-edge bleed overrides.
- No physical print verification of marks/trim tolerances.

Priority: **P2** (basic marks/bleed done; printer-specific marks later).

## 5. Broader remaining work

### P0 — production readiness

- Build and run the Docker image: verify ffmpeg-static on Alpine/musl,
  fontconfig resolves all bundled fonts, and migrations/entrypoint work. The
  runtime now accepts `FFMPEG_PATH`/`FFPROBE_PATH` overrides for a system/LGPL
  build.
- Resolve `ffmpeg-static` GPL redistribution or switch to an LGPL/system ffmpeg.
- Real-world video matrix: HEVC 720p and 4K H.264 import+analysis verified;
  still cover VFR/HDR/rotation/phone MOV/HEVC 4K and tune thresholds.
- AI gateway: verified `GLM-5.3-Flash` image input and structured ranking on the
  LAN LiteLLM gateway (`http://litellm.example.com:4000/v1`, `LITELLM_API_KEY`); add
  caching, cost/latency budgets and implement the native `GLM-5.3-Flash` video
  adapter (the model advertises MP4/MKV/MOV input).
- Export worker: verified with PostgreSQL/local storage, an S3-compatible server
  (s3rver) and two Node processes using `FOR UPDATE SKIP LOCKED`; verify against
  the actual R2 bucket and production worker count.

### P1 — product completion

- Inline links and richer rich-text objects.
- PDF/X-4 metadata/preflight and CMYK profiles (sRGB output intent is done).
- Durable batch queue / multi-worker if deployment needs it; pause mid-item.
- Contact-sheet has `contain` fit; custom per-cell fit policy remains optional.
- QR link back to the original video.
- Native video-input model adapter implementation.
- Candidate-frame TTL/storage GC and accepted-frame policy on video deletion.
- Stream upload/import for large files; S3 Range runtime verification.

### P2 — experience and scale

- Mobile/responsive batch panel and extract dialog; the Chinese mobile export
  dialog was checked at 390×844 without horizontal overflow.
- Chinese UI screenshots and copy review remain for batch/video states (export
  dialog mobile screenshot captured).
- E2E: batch pause/cancel/retry, background export, Docker smoke.
- Subset the bundled handwriting font for web (current ~5.6 MB).
- Async export for very large albums (already via jobs, but still memory-bound
  per page/PDF).
- Authentication for non-LAN deployments.
- ICC/CMYK printer profiles, soft proof, physical proof workflow.
- Vector PDF text, PDF/X preflight, bleed artwork beyond edge replication.

## 6. 33 × 33.9 cm album and individual 4-inch prints

### Implemented

- Built-in `album-33-nine-grid` template: 330 × 339 mm page, 3 × 3 openings,
  millimetre frames and 2 mm padding.
- Built-in `album-33-nine-grid-4cun` variant: nine exact 76.2 × 101.6 mm
  openings so the page and the individual print show the same crop.
- `albums.create` accepts `spineMm`; the 33 × 33.9 cm preset records the 5.5 cm
  spine/thickness in `album_projects.settings` (metadata only, not a layout
  surface).
- `POST /api/v1/albums/{id}/photos/export` renders **one JPEG per placed frame**
  and returns a ZIP: 4-inch (76.2 × 101.6 mm) or 4R (101.6 × 152.4 mm), at
  72–600 DPI (default 300), orientation `auto`/`portrait`/`landscape`,
  cover-cropped into the paper, with the frame recipe applied from the original.
- The export dialog exposes size, orientation, synchronous ZIP and a background
  photo job; `/templates` is now a real gallery with wireframe previews and
  “create an album with this template”.

### Still missing

- The synchronous path is capped at 300 placements. Larger albums can use the
  background `images` job, but the ZIP is still assembled in memory and streams
  are not implemented.
- Output is sRGB JPEG only; no ICC soft-proof or per-photo PDF/X.
- Custom template authoring and template-document import/export remain.

Priority: **4-inch sync and background export are done**; streaming ZIP is P2.

## Verification baseline

- `npm test`: **372 tests / 41 files**, including export-job formats, crop-mark/
  bleed, PDF boxes, text editing/wrapping/rich text, snapping, alignment,
  z-order and photo ZIP coverage.
- `format:check`, `lint`, `typecheck`, `build` pass on the current tree.
- Docker image build not yet verified (no daemon in this environment).
