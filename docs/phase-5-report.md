# Phase 5 report — Print export v1 (extended)

Date: **2026-12-03** · Version `0.1.0`

This increment started as a synchronous print-export path and now includes
background export jobs, crop marks, bleed artwork, text rendering, sRGB/generic
CMYK ICC, vector PDF text and PDF print boxes. Named press profiles and PDF/X
preflight remain future work.

## Delivered

### Validation

`GET /api/v1/albums/{id}/validation`

- missing/unreadable photographs (error)
- empty frames and pages (warning)
- frame outside the trim box (error)
- frames overlapping the safe margin (warning)
- overlapping frames (warning)
- effective DPI below 200 (warning) and 120 (error)
- text elements are rendered as a raster overlay (no warning)

The validation response includes page metrics, issue codes, severities and a
summary. PDF export is blocked while any error remains.

### Page renderer

`GET /api/v1/albums/{id}/pages/{pageId}/render?dpi=72..600`

- media box = trim + bleed
- photos rendered from originals through `EditRecipeV1`
- cover-fit into the frame opening after padding
- edge artwork extended into the bleed (`bleedArtwork`, default true)
- optional crop marks outside the trim box (`cropMarks`)
- text elements rasterized as a transparent overlay
- JPEG q95, sRGB or generic CMYK ICC profile, DPI metadata

### PDF export

- page text is drawn as vector text with embedded OFL fonts (no raster caption
  in the PDF); page JPEG downloads keep the raster proof overlay
- sRGB or generic CMYK output with matching ICC/OutputIntent
- XMP `pdfx:GTS_PDFXVersion="PDF/X-4"` plus Media/Bleed/Trim boxes
- vector text uses embedded Smiley Sans / Ma Shan Zheng / LXGW WenKai fonts

`POST /api/v1/albums/{id}/export` `{ dpi, pageIds?, cropMarks?, bleedArtwork? }`

- re-runs validation and rejects blocking errors
- one PDF page per album page
- MediaBox (trim + bleed), BleedBox (media) and TrimBox (finished page)
- sRGB ICC OutputIntent in the PDF catalog
- embeds page JPEGs with `pdf-lib`
- returns `Content-Disposition` and `X-AlbumForge-Pages`/`Dpi`

### Background export jobs

- `POST /api/v1/albums/{id}/exports` creates a queued job
- `GET /api/v1/albums/{id}/exports` lists recent jobs
- `GET /api/v1/exports/{jobId}` reports status/progress/error
- `POST .../cancel` aborts the current page render
- `POST .../retry` resets failed/cancelled jobs and deletes the old artifact
- `GET .../download` streams the retained PDF
- artifacts live under `exports/{jobId}/…`; retention is
  `EXPORT_RETENTION_DAYS` (default 7)
- each Node process runs a queue loop; jobs are claimed atomically with
  `FOR UPDATE SKIP LOCKED`, so multiple workers do not duplicate a job.
- A crashed worker can leave a `running` row; add a lease/heartbeat or cancel and
  retry. Queued rows are picked up by any running worker.

### Designer UI

- **Export** in the toolbar
- validation summary: pages, errors, warnings
- per-page issue badges with effective-DPI detail
- 150/300 DPI selector
- crop-mark and bleed-artwork toggles (default on)
- **Download current page** JPEG and **Download PDF**
- background export with progress, cancel/retry/download and recent jobs
- blocking errors disable PDF and background export
- text editing in the page inspector: content, bundled font family, size,
  alignment and delete

## Verification

- `npm test`: **317 tests / 31 files**
- `format:check`, lint, typecheck, build pass
- Runtime smoke on PostgreSQL 19 / local storage:
  - validation: 0 errors, warnings for low effective DPI
  - page render at 150 DPI: JPEG at media size
  - synchronous PDF: 1 page, media box `612.3 × 858.9 pt` (216 × 303 mm)
  - PDF TrimBox `595.3 × 841.9 pt` with 3 mm offset; BleedBox = media
  - PDF catalog has a matching ICC OutputIntent (sRGB or generic CMYK)
  - CMYK export produced a valid PDF with embedded fonts and XMP metadata
  - PDF text is vector (`Font` resources present); page JPEGs remain raster proofs
  - background job at 150 DPI: succeeded, 245,364-byte PDF, download 200
  - background job at 300 DPI: cancelled, retried, then succeeded with 663,017
    bytes
  - text editor: added content, switched to Smiley Sans, autosaved; API reload
    returned the text with `fontFamily` and `fontSizeMm`
  - S3-compatible storage (s3rver): 150 DPI job succeeded (251,806-byte PDF),
    artifact `HeadObject`/download 200, video Range request 206
  - two Node processes sharing PostgreSQL: a directly queued job was claimed by
    the background loop and succeeded; `FOR UPDATE SKIP LOCKED` was unit-tested
    with two managers
- No console errors in Chromium.

## Known gaps

- Captions/titles use bundled OFL fonts; generic text without a family still
  falls back to DejaVu in Docker.
- Generic CMYK is available, but FOGRA/GRACoL/Japan Color profiles, soft proof
  and PDF/X preflight are not implemented; see `print-color.md`.
- Export workers coordinate through DB claims; stale `running` rows from a
  crash are not auto-recovered (cancel then retry).
- Progress is page-level; cancellation waits for the current page render.
- No authentication on downloads.
- 20-page stress test and S3/R2 runtime verification are not run yet.

## Next increment

1. PDF/X-4 preflight and named CMYK/FOGRA/GRACoL profiles.
2. Vector/searchable text and font embedding.
3. Durable multi-worker export queue / auto-recovery.
4. S3/R2 artifact and download verification.
5. Authentication and signed download URLs.
