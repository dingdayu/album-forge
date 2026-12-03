# Video moments v1 — implementation report

Date: **2026-12-03** · Status: **delivered (v1 scope extended on request)**
Design: [research/video-highlights.md](./research/video-highlights.md)

## Delivered

### Import, metadata and streaming

- Existing upload and filesystem-root import paths detect `.mp4/.m4v/.mov/.webm/.mkv/.avi`
  or `video/*` MIME.
- SHA-256 duplicate detection; originals are stored unchanged.
- `ffprobe` metadata: duration, dimensions, fps, codec, rotation, audio presence.
- `ffmpeg` poster at a bounded timestamp; poster and original are served by API.
- Video streaming is range-aware end to end: local storage streams directly from
  the validated file with an inclusive range, S3 sends a `Range` request, and the
  route returns 206 with `Content-Range` without buffering the whole object.

### Analysis

- Manual async task per video (`POST /videos/{id}/analyze`), with DB-backed
  status/progress/stage and an in-process worker.
- Scene cuts through `ffmpeg select='gt(scene,0.3)',showinfo`; interval fallback
  when no cuts are detected.
- Candidates at 32%/68% of each scene (one for short scenes), capped at 60.
- Quality score: Laplacian sharpness, exposure and colour spread.
- Audio energy: mono 8 kHz PCM buckets, RMS peaks; candidates within 1.5 s get a
  small boost and an “audio peak” reason.
- Motion energy: 4 fps 64×64 grayscale frame differences; candidates within
  1.2 s of a peak get a small boost and a “motion” reason.
- Optional AI semantic ranking: up to 8 candidate thumbnails are sent to the
  configured image VLM, which returns advisory boosts/reasons. Ranking is
  fail-open and defaults on when an AI gateway is configured
  (`VIDEO_AI_RANKING=false` keeps it local-only). A native
  video-input adapter boundary exists (`VIDEO_AI_NATIVE_MODEL`) but intentionally
  returns 501 until a native model is implemented.
- Candidate previews at ≤720 px are stored as temporary derivatives. A
  re-analysis deletes previews that are no longer part of the new result.

### Large files

- Analysis, frame extraction and accepted-frame extraction use
  `withVideoSource` instead of reading the whole object into memory.
- Local storage passes ffmpeg the validated stored path directly; S3/R2 streams
  into a bounded temp file and removes it afterwards.
- Upload-time probing still uses the already-buffered upload bytes.
- `readVideoBytes` remains for callers that explicitly need bytes; the analysis
  and streaming paths no longer use it.

### Review and story page

- `/videos` list with poster, duration, resolution, audio, status and progress.
- Extract dialog: player, candidates, multi-select, auto-pick, reasons, layout
  selector and album selector.
- Layouts: 2, 4, 6, 9, hero+strip and a 3-column **contact sheet** (adaptive
  1–3 rows for 2–9 frames).
- The contact sheet writes one caption text per frame (`mm:ss`) with normalized
  position, centered alignment and JSON typography (`fontSizeMm`, colour, family,
  line height). Captions use the bundled Ma Shan Zheng brush-handwriting face;
  the title uses Smiley Sans / 得意黑. LXGW WenKai is the Kai fallback.
- **Create story page** extracts accepted frames at original resolution, creates
  a page, and writes frames and captions in one request.
- **Add frames to library** extracts accepted frames without creating a page.
- Accepted frames become `photo_assets` with `sourceRef.videoId` and
  `sourceRef.timestampMs`; they reuse the whole existing photo pipeline.
- The designer canvas renders page texts; the print renderer rasterizes a text
  overlay above the photos, so captions appear in print output and the old
  “text not rendered” warning is gone.

### Batch queue (v1, moved from the v2 plan)

- Manual batch analysis of selected library videos or a scanned server folder.
- Folder scan imports new videos, reuses duplicates and skips failures; caps at
  500 videos and 2000 directories with paginated listings.
- Queue runs sequentially with per-item status/progress, pause between items,
  resume, cancel (aborts the current analysis) and retry-failed (new batch).
- Batch metadata is process-local; per-video status remains durable in
  `video_assets`.

### UI states

- Single video: queued → scenes → audio → motion → candidates → AI → ready, with
  percentage, stage text, polling and cancel.
- Batch: running/paused/completed/cancelled, processed/total progress, current
  video, queue list, pause hint, retry-failed and recent batches.
- Folder batch dialog: root, path, recursive option, scan summary and errors.
- Empty/error/retry states; no auto-apply; every extraction requires a click.

## Verification

- `npm test`: **317 tests / 31 files** (video story layouts, contact captions,
  candidate drafting, frame scoring, AI ranking merge/fail-open, motion peaks,
  batch state machine, ffprobe metadata, frame extraction, local/streamed video
  source, text overlay rendering and temp-file cleanup included).
- `format:check`, lint, typecheck, build pass.
- Runtime smoke with PostgreSQL 19, local storage, ffmpeg-static 7.0.2:
  - import → poster and range stream (206);
  - single analysis → 3 candidates on a 5 s 640×360 clip, 2 audio peaks,
    1 motion peak, motion boost applied;
  - AI ranking with a fake ranking gateway → `aiRanking={model:"mock-rank",applied:2}`;
  - real LAN LiteLLM (`GLM-5.3-Flash`, sRGB image input, structured output) →
    analysis succeeded with `aiRanking={model:"GLM-5.3-Flash",applied:3}`;
  - HEVC 720p and 4K H.264 clips imported/probed and analyzed successfully;
  - AI ranking with an invalid/missing gateway → analysis still succeeds,
    `aiRanking:null` (fail-open);
  - folder batch on 3 files → imported 2, duplicate 1, all 3 succeeded;
  - pause → current item finished, next stayed pending; resume → running;
    cancel → current cancelled, batch cancelled;
  - accepted frames 1280×720 with `source_type='external'` and
    `source_ref={videoId,timestampMs}`; duplicate extraction returns
    `duplicate:true`;
  - contact-sheet page with 6 frames and 6 timestamp captions rendered to a
    150 DPI JPEG (1276×1789) through the normal print path.
- Chromium `/videos`, batch panel, folder dialog and extract dialog: no console
  errors.

## Known limitations

- Batch metadata is process-local; a restart loses batch history. Per-video
  status is durable and the user can start a new batch.
- Pause takes effect between videos; an in-flight analysis is allowed to finish.
- AI ranking defaults on when an AI gateway is configured and uses the image VLM, not a native video model.
  Gateways without structured output may reject ranking; it fails open.
- Contact-sheet photos are cover-cropped to the page grid; a future `contain` /
  custom-fit frame option would preserve the full video frame.
- Captions use bundled OFL fonts (Ma Shan Zheng, Smiley Sans, LXGW WenKai) in
  both browser preview and the Docker runner. Generic text without a family still
  falls back to DejaVu Sans in Docker.
- Aborting motion analysis returns promptly but the already-spawned ffmpeg
  process is not killed (the shared helper has no signal support).
- Candidate previews are deleted on re-analysis but there is no age-based TTL.
- `ffmpeg-static` is a bundled GPL static build; Docker/redistribution still
  needs a licence review and a deliberate binary choice.

## Next

1. QR link to the original video.
2. Native video-input model adapter implementation.
3. Optional `contain`/custom-fit contact-sheet frames.
4. Durable batch history (DB-backed queue) if multi-worker support is needed.
5. Better deduplication and event-level story grouping.
