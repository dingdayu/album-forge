# API Reference

Base path: **`/api/v1`**. In the browser, call relative paths on the same
origin (for example `fetch('/api/v1/system/info')`). The default local origin is
`http://localhost:3000`. There is no CORS configuration because no
cross-origin client is supported.

Implemented endpoints cover health/system, the sandboxed filesystem, photo
upload/import/content, AI analysis, edit proxy/proof, albums/pages and built-in
templates, print validation/render/export, and video import/analysis/frames/batch.
Write endpoints validate input and use the same error envelope. There is **no
authentication and no text-editor API yet**. See [roadmap.md](./roadmap.md) for
what is planned.

## Conventions

### Request correlation

Send an optional `X-Request-ID` header. The server truncates it to 128
characters; if absent, it generates a UUID. Every response (success or error)
includes `X-Request-ID`. Error bodies repeat it as `error.request_id`.

```bash
curl -i -H 'X-Request-ID: demo-123' http://localhost:3000/api/v1/health/live
```

### Response headers

| Header          | Value                                    |
| --------------- | ---------------------------------------- |
| `Content-Type`  | `application/json` (JSON endpoints)      |
| `X-Request-ID`  | Incoming id or generated UUID            |
| `Cache-Control` | `no-store` on every wrapped API response |

### Error envelope

Every expected or unexpected failure uses one shape:

```json
{
  "error": {
    "code": "validation_error",
    "message": "request validation failed",
    "details": {
      "issues": [
        {
          "path": ["limit"],
          "message": "Too small: expected number to be >=1",
          "code": "too_small"
        }
      ]
    },
    "request_id": "b0e6f5d2-6a91-4d2a-9f27-6f3b8f4c1a10"
  }
}
```

### Error codes

| HTTP | `code`                         | When                                                                                                          |
| ---- | ------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| 400  | `bad_request`                  | Absolute path, `..` traversal, backslash/NUL, path too long, path outside the root, target is not a directory |
| 403  | `filesystem_permission_denied` | The process cannot read the directory                                                                         |
| 404  | `not_found`                    | Unknown root id, missing directory                                                                            |
| 409  | `filesystem_root_unavailable`  | Configured root is missing or not a directory                                                                 |
| 409  | `conflict`                     | Reserved for optimistic-concurrency conflicts; not emitted by any Phase 1 route                               |
| 422  | `validation_error`             | Query/Zod validation failure                                                                                  |
| 500  | `internal_error`               | Unexpected failure; details are intentionally empty                                                           |

Expected `AppError` messages are sanitised before leaving the server:
PostgreSQL URLs and `password=` values are replaced with `<redacted>`.

## Endpoints

### `GET /api/v1`

Service discovery. Lists the implemented endpoint paths.

```bash
curl -s http://localhost:3000/api/v1
```

```json
{
  "name": "AlbumForge Studio API",
  "version": "0.1.0",
  "apiVersion": "v1",
  "endpoints": [
    "/api/v1/health/live",
    "/api/v1/health/ready",
    "/api/v1/health/version",
    "/api/v1/system/info",
    "/api/v1/filesystem/roots",
    "/api/v1/filesystem/entries?root=<id>&path=<relative>"
  ]
}
```

---

## Phase 3 endpoints (2026-12-02)

| Method   | Path                                 | Purpose                                                |
| -------- | ------------------------------------ | ------------------------------------------------------ |
| `GET`    | `/api/v1/system/capabilities`        | Runtime, sharp formats, accelerators, selected backend |
| `GET`    | `/api/v1/assets/{id}/proxy`          | Cached 2560 px sRGB WebP edit proxy                    |
| `POST`   | `/api/v1/assets/{id}/proof`          | JPEG proof rendered from the original                  |
| `POST`   | `/api/v1/assets/{id}/proof/report`   | Proxy↔proof ΔE00 and geometry report                   |
| `GET`    | `/api/v1/templates`                  | Built-in layout summaries                              |
| `GET`    | `/api/v1/templates/{slug}`           | One layout with normalized frames                      |
| `GET`    | `/api/v1/albums`                     | Projects with page counts                              |
| `POST`   | `/api/v1/albums`                     | Create a project, optionally with a template page      |
| `GET`    | `/api/v1/albums/{id}`                | Project with ordered pages, frames and texts           |
| `PATCH`  | `/api/v1/albums/{id}`                | Update metadata with `revision`                        |
| `DELETE` | `/api/v1/albums/{id}`                | Delete the project and children                        |
| `GET`    | `/api/v1/albums/{id}/pages`          | Ordered pages                                          |
| `POST`   | `/api/v1/albums/{id}/pages`          | Add a page, optionally from a template                 |
| `PATCH`  | `/api/v1/albums/{id}/pages/{pageId}` | Replace page layout atomically                         |
| `DELETE` | `/api/v1/albums/{id}/pages/{pageId}` | Delete and renumber pages                              |
| `POST`   | `/api/v1/albums/{id}/photos/export`  | Export each placed photo as a 4-inch/4R JPG ZIP        |

### Video endpoints (v1)

| Method | Path                                           | Purpose                                         |
| ------ | ---------------------------------------------- | ----------------------------------------------- |
| `GET`  | `/api/v1/videos?limit&offset`                  | Video list with analysis status                 |
| `GET`  | `/api/v1/videos/{id}`                          | Metadata + analysis result                      |
| `GET`  | `/api/v1/videos/{id}/poster`                   | JPEG poster                                     |
| `GET`  | `/api/v1/videos/{id}/stream`                   | Range-capable original stream                   |
| `POST` | `/api/v1/videos/{id}/analyze`                  | Start in-process analysis                       |
| `POST` | `/api/v1/videos/{id}/cancel`                   | Abort analysis                                  |
| `GET`  | `/api/v1/videos/{id}/candidates/{candidateId}` | Candidate JPEG                                  |
| `POST` | `/api/v1/videos/{id}/frames`                   | Extract accepted timestamps into photo assets   |
| `GET`  | `/api/v1/videos/batch`                         | List recent in-process batches                  |
| `POST` | `/api/v1/videos/batch`                         | Start a batch from video ids or a server folder |
| `GET`  | `/api/v1/videos/batch/{id}`                    | Batch detail and item progress                  |
| `POST` | `/api/v1/videos/batch/{id}/pause`              | Pause after the current video                   |
| `POST` | `/api/v1/videos/batch/{id}/resume`             | Resume the queue                                |
| `POST` | `/api/v1/videos/batch/{id}/cancel`             | Abort the current item and stop                 |
| `POST` | `/api/v1/videos/batch/{id}/retry`              | Start a new batch with failed items             |

`POST /videos/{id}/frames` accepts `{ "timestampsMs": [1000, 5000] }` and returns
photo assets at the original video resolution with `sourceRef.videoId` and
`sourceRef.timestampMs`. Video uploads/root imports are detected by extension or
`video/*` MIME type on the existing `/assets/upload` and `/assets/import`
endpoints.

A batch start accepts either `{ "videoIds": ["..."] }` or
`{ "rootId": "photos", "path": "2026/summer", "recursive": true }`. Folder scans
import new videos, reuse duplicates and cap at 500 videos. Batch metadata is
in-process; per-video status remains in `video_assets`, so a restart can be
followed by a new batch.

`/videos/{id}/stream` honours `Range` with `206` + `Content-Range`; local storage
streams the validated file directly and S3 sends a `Range` request. Analysis uses
a local path or a streamed temp file, not a full in-memory buffer.

Candidate analysis reports `audioPeaks`, `motionPeaks`, an optional `aiRanking`
(`{model, applied}`, null when disabled or failed) and candidate reasons such as
`audio peak`, `motion`, `ai pick`. AI ranking defaults on when an AI gateway is
configured; set `VIDEO_AI_RANKING=false` to keep analysis local-only.

### Validate and export

```bash
curl -s http://localhost:3000/api/v1/albums/<album>/validation

curl -s -X POST http://localhost:3000/api/v1/albums/<album>/export \
  -H 'Content-Type: application/json' \
  -d '{"dpi":300,"cropMarks":true,"registrationMarks":false,"colorBars":false,"includeSlug":false,"bleedArtwork":true,"colorSpace":"srgb"}' --output album.pdf

curl -s "http://localhost:3000/api/v1/albums/<album>/pages/<page>/render?dpi=300" \
  --output page.jpg
```

### Color profiles and soft proof

```bash
curl -s http://localhost:3000/api/v1/system/color-profiles | jq
curl -s -X POST http://localhost:3000/api/v1/albums/<album>/pages/<page>/soft-proof \
  -H 'Content-Type: application/json' -d '{"dpi":150}' | jq
```

The profile registry reports runtime sRGB/generic CMYK plus optional
FOGRA39/GRACoL/Japan Color files from `ICC_PROFILE_DIR` or the matching
`ICC_PROFILE_*` variables. Soft proof renders one page in sRGB and generic CMYK
and returns CIEDE2000 mean/p95/max; it is not an ICC press proof.

### Structural PDF preflight

```bash
curl -s -X POST http://localhost:3000/api/v1/albums/<album>/preflight \
  -H 'Content-Type: application/json' \
  -d '{"dpi":300,"cropMarks":true,"bleedArtwork":true,"colorSpace":"srgb"}' | jq
```

Builds the PDF and checks pages, BleedBox/TrimBox, OutputIntent, XMP PDF/X
marker and embedded fonts. The report always sets `certifiedPdfX: false`:
veraPDF or Ghostscript validation is still required before claiming PDF/X-4
certification.

### Individual photo prints

```bash
curl -s -X POST http://localhost:3000/api/v1/albums/<album>/photos/export \
  -H 'Content-Type: application/json' \
  -d '{"size":"4cun","orientation":"auto","dpi":300}' --output photos.zip
```

The same payload can be queued with `POST /api/v1/albums/{id}/exports` and
`"format": "images"`; the worker stores the ZIP and it downloads through
`/api/v1/exports/{jobId}/download`.

Each frame with a photograph becomes one JPEG, ordered by page and frame
position (`p01-f01.jpg`, `p01-f02.jpg`, …). `size` is `4cun`
(76.2 × 101.6 mm, the common Chinese 4-inch print) or `4r`
(101.6 × 152.4 mm). `orientation` is `auto` (follow the frame), `portrait`, or
`landscape`. Photos are cover-cropped into the paper, rendered from the original
through the frame recipe, and the JPEG records the requested DPI. Empty frames
are skipped; a photograph placed in several frames is exported once per
placement. Response headers include `X-AlbumForge-Photos`,
`X-AlbumForge-Pages` and `X-AlbumForge-Photo-Size`.

### Background export jobs

| Method | Path                               | Purpose                           |
| ------ | ---------------------------------- | --------------------------------- |
| `POST` | `/api/v1/albums/{id}/exports`      | Create a queued PDF job           |
| `GET`  | `/api/v1/albums/{id}/exports`      | List recent jobs for the album    |
| `GET`  | `/api/v1/exports/{jobId}`          | Job status, progress and settings |
| `POST` | `/api/v1/exports/{jobId}/cancel`   | Cancel the active job             |
| `POST` | `/api/v1/exports/{jobId}/retry`    | Retry a failed/cancelled job      |
| `GET`  | `/api/v1/exports/{jobId}/download` | Download the retained PDF         |

Create accepts `{ "dpi": 300, "pageIds": [], "cropMarks": true, "bleedArtwork": true, "colorSpace": "srgb" }`.
For individual photo jobs use `{ "format": "images", "size": "4cun", "orientation": "auto", "dpi": 300 }`;
the artifact is a ZIP (`application/zip`) and the download endpoint reports the
stored content type.
`colorSpace` is `srgb` or `cmyk`; PDF text is vector with embedded fonts and the
PDF includes PDF/X-shaped XMP and an ICC OutputIntent (preflight is not yet
certified).
An empty `pageIds` means all pages. Artifacts are stored under
`exports/{jobId}/…` and expire after `EXPORT_RETENTION_DAYS` (default 7). The
worker is in-process; rows are durable, but a `queued`/`running` row left by a
restart must be cancelled and retried.

The preflight response sets `certifiedPdfX: true` only when veraPDF is installed
(detected through `VERAPDF_PATH` or PATH) and reports a pass. Without it the
report is structural only.

PDF export is rejected with `422 export_validation_failed` while preflight has
blocking errors. Successful PDF responses include `X-AlbumForge-Pages` and
`X-AlbumForge-Dpi`.

### Create an album

```bash
curl -s -X POST http://localhost:3000/api/v1/albums \
  -H 'Content-Type: application/json' \
  -d '{"name":"Summer 2026","templateSlug":"square-12-nine-grid"}'
```

### Save a page layout

`frames` are normalized to the trim box (`x`, `y`, `width`, `height` in
`0..1`). Page writes bump the album revision.

```bash
curl -s -X PATCH http://localhost:3000/api/v1/albums/<album>/pages/<page> \
  -H 'Content-Type: application/json' \
  -d '{"frames":[{"assetId":"<asset>","x":0.05,"y":0.05,"width":0.4,"height":0.4}]}'
```

A stale album `revision` on `PATCH /albums/{id}` returns
`409 revision_conflict` with `details.currentRevision`.

Each frame may include a nullable `recipe` (`EditRecipeV1`): normalized crop,
rotation, flips and look parameters. It is validated at the API boundary and
stored on `photo_frames.recipe`; template swaps keep the placed asset but clear
the recipe because the opening geometry changed.

### Edit recipe and proof

```bash
curl -s -X POST http://localhost:3000/api/v1/assets/<asset>/proof \
  -H 'Content-Type: application/json' \
  -d '{"recipe":{"schemaVersion":1,"crop":{"x":0,"y":0,"width":1,"height":1},"rotation":0,"flipHorizontal":false,"flipVertical":false,"look":{"preset":"natural","exposure":0,"contrast":0,"saturation":0,"temperature":0,"tint":0,"sharpen":0}},"maxDimension":1600}'
```

The response is JPEG (not JSON) with `X-AlbumForge-*` headers. The report
endpoint returns:

```json
{
  "schemaVersion": 1,
  "sampleSize": 512,
  "source": "original",
  "proxy": { "width": 512, "height": 329 },
  "geometry": { "width": 512, "height": 329, "aspectDelta": 0 },
  "deltaE": { "mean": 0.57, "p95": 1.47, "max": 11.46 },
  "renderMs": 154
}
```

Measured values are returned as-is. The ADR-16 target is p95 ≤ 2.0 and max ≤ 4.0;
isolated edge pixels can exceed the max in the v1 lossy-proxy pipeline.

### `GET /api/v1/health/live`

Dependency-free liveness probe. Use it for container health checks and process
supervision. Always `200` when the process can serve requests.

```bash
curl -s http://localhost:3000/api/v1/health/live
```

```json
{
  "status": "ok",
  "service": "albumforge",
  "version": "0.1.0",
  "environment": "development",
  "time": "2026-12-01T12:00:00.000Z"
}
```

`environment` is `APP_ENV` when set, otherwise `NODE_ENV`.

---

### `GET /api/v1/health/ready`

Readiness probe. Checks PostgreSQL (`select 1`) and the active storage backend in
parallel, each bounded by `DB_HEALTH_TIMEOUT_MS` (default 3000 ms).

| Condition                       | HTTP  | `status`   |
| ------------------------------- | ----- | ---------- |
| Database and storage both `ok`  | `200` | `ready`    |
| Either check fails or times out | `503` | `degraded` |

The body shape is identical for both statuses, so clients can parse it once.

```bash
curl -s http://localhost:3000/api/v1/health/ready
```

Ready:

```json
{
  "status": "ready",
  "version": "0.1.0",
  "checks": [
    { "name": "database", "status": "ok", "latencyMs": 2.31, "detail": null },
    { "name": "storage", "status": "ok", "latencyMs": 0.87, "detail": null }
  ],
  "checkedAt": "2026-12-01T12:00:00.000Z"
}
```

Degraded (`503`):

```json
{
  "status": "degraded",
  "version": "0.1.0",
  "checks": [
    {
      "name": "database",
      "status": "error",
      "latencyMs": 3001.2,
      "detail": "timed out after 3000 ms"
    },
    { "name": "storage", "status": "ok", "latencyMs": 1.02, "detail": null }
  ],
  "checkedAt": "2026-12-01T12:00:03.001Z"
}
```

For local storage, `check()` verifies the directory exists, is writable, and
can create/remove a probe file. For S3, it performs a `HeadBucket`.

---

### `GET /api/v1/health/version`

Build and API version metadata without touching dependencies.

```bash
curl -s http://localhost:3000/api/v1/health/version
```

```json
{
  "service": "albumforge",
  "version": "0.1.0",
  "apiVersion": "v1",
  "environment": "development"
}
```

---

### `GET /api/v1/system/info`

Safe runtime summary for the UI. It deliberately contains **no host paths,
credentials or connection strings**.

```bash
curl -s http://localhost:3000/api/v1/system/info
```

```json
{
  "name": "AlbumForge Studio",
  "version": "0.1.0",
  "apiVersion": "v1",
  "environment": "development",
  "storageBackend": "local",
  "aiConfigured": false,
  "ai": {
    "configured": false,
    "provider": "openai-compatible",
    "baseUrlHost": null,
    "visionModel": null,
    "textModel": null,
    "structuredOutputs": true,
    "mastraAgents": ["photo-analyst"]
  },
  "maxUploadMb": 50,
  "filesystemRoots": [
    {
      "id": "photos",
      "label": "Photo Library",
      "readOnly": true,
      "available": true
    }
  ],
  "features": {
    "photoLibrary": true,
    "albumDesigner": true,
    "aiAssistant": false,
    "printExport": false
  }
}
```

`storageBackend` is `local` or `s3`. `aiConfigured` is true only when
`AI_BASE_URL`, `AI_API_KEY` and `AI_VISION_MODEL` are all set. `maxUploadMb` is
the server upload limit. `photoLibrary` and `albumDesigner` are true; the
remaining flags exist so the UI does not imply unimplemented workflows are
available.

---

### `GET /api/v1/filesystem/roots`

Lists configured photo roots. Paths are never returned. `available` reports
whether the configured directory currently exists and is a directory; it is
computed per request.

```bash
curl -s http://localhost:3000/api/v1/filesystem/roots
```

```json
[
  {
    "id": "photos",
    "label": "Photo Library",
    "readOnly": true,
    "available": true
  }
]
```

With no `FILESYSTEM_ROOTS`, the response is `[]`.

---

### `GET /api/v1/filesystem/entries`

Browses one directory inside a configured root. Read-only.

#### Query parameters

| Name                 | Type    | Default | Validation / behaviour                                                                                                            |
| -------------------- | ------- | ------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `root`               | string  | —       | **Required**, non-empty. Must match a configured root id (lowercase slug, max 32 characters)                                      |
| `path`               | string  | `''`    | Relative POSIX path. Absolute paths, `..`, backslashes, NUL and paths > 4096 characters are rejected. Empty or `.` means the root |
| `imagesOnly`         | boolean | `false` | Accepts `true`, `false`, `1`, `0` only                                                                                            |
| `includeDirectories` | boolean | `true`  | Same boolean encoding                                                                                                             |
| `sort`               | enum    | `name`  | `name`, `size`, `modified`                                                                                                        |
| `order`              | enum    | `asc`   | `asc`, `desc`                                                                                                                     |
| `offset`             | integer | `0`     | `>= 0`                                                                                                                            |
| `limit`              | integer | `100`   | `1..500`; the browser also clamps                                                                                                 |

Unknown query parameters are ignored. Repeated parameters keep the last value.
Directories always sort before files, then the selected key applies within each
kind.

```bash
curl -sG http://localhost:3000/api/v1/filesystem/entries \
  --data-urlencode 'root=photos' \
  --data-urlencode 'path=2024/Summer' \
  --data-urlencode 'imagesOnly=true' \
  --data-urlencode 'sort=modified' \
  --data-urlencode 'order=desc' \
  --data-urlencode 'limit=50'
```

```json
{
  "root": {
    "id": "photos",
    "label": "Photo Library",
    "readOnly": true,
    "available": true
  },
  "path": "2024/Summer",
  "parent": "2024",
  "entries": [
    {
      "name": "beach.jpg",
      "path": "2024/Summer/beach.jpg",
      "kind": "file",
      "isImage": true,
      "sizeBytes": 4821002,
      "modifiedAt": "2024-07-14T09:12:31.000Z",
      "extension": "jpg",
      "isSymlink": false
    },
    {
      "name": "sunset.heic",
      "path": "2024/Summer/sunset.heic",
      "kind": "file",
      "isImage": true,
      "sizeBytes": 3110020,
      "modifiedAt": "2024-07-14T18:44:02.000Z",
      "extension": "heic",
      "isSymlink": false
    }
  ],
  "total": 2,
  "offset": 0,
  "limit": 50,
  "hasMore": false
}
```

`parent` is `null` at the root and `""` for a first-level directory. `total` is
the number of entries after filtering, before pagination. `isImage` is based on
the extension allow-list: `.jpg`, `.jpeg`, `.png`, `.webp`, `.tif`, `.tiff`,
`.heic`, `.heif`, `.avif`, `.bmp`. File content is **not** returned by this
endpoint.

Symlinks that resolve inside the root are listed with `isSymlink: true`;
symlinks that escape the root are omitted and logged. A symlinked directory
cannot be traversed outside the root.

#### Error examples

Traversal (`400`):

```bash
curl -sG http://localhost:3000/api/v1/filesystem/entries \
  --data-urlencode 'root=photos' --data-urlencode 'path=../etc'
```

```json
{
  "error": {
    "code": "bad_request",
    "message": "path traversal is not allowed",
    "details": { "path": "../etc" },
    "request_id": "…"
  }
}
```

Unknown root (`404`):

```json
{
  "error": {
    "code": "not_found",
    "message": "filesystem root not found",
    "details": { "root": "unknown" },
    "request_id": "…"
  }
}
```

Invalid limit (`422`):

```json
{
  "error": {
    "code": "validation_error",
    "message": "request validation failed",
    "details": {
      "issues": [
        {
          "path": ["limit"],
          "message": "Too small: expected number to be >=1",
          "code": "too_small"
        }
      ]
    },
    "request_id": "…"
  }
}
```

Unavailable root (`409`):

```json
{
  "error": {
    "code": "filesystem_root_unavailable",
    "message": "the configured filesystem root is not available",
    "details": { "root": "photos" },
    "request_id": "…"
  }
}
```

Permission denied (`403`):

```json
{
  "error": {
    "code": "filesystem_permission_denied",
    "message": "permission denied while reading the directory",
    "details": { "path": "private", "cause": "Error" },
    "request_id": "…"
  }
}
```

### `GET /api/v1/assets`

Paginated photo library. Query parameters:

| Name         | Values                                             | Default      |
| ------------ | -------------------------------------------------- | ------------ |
| `q`          | filename substring                                 | —            |
| `sort`       | `filename`, `capturedAt`, `importedAt`, `fileSize` | `importedAt` |
| `order`      | `asc`, `desc`                                      | `desc`       |
| `from`, `to` | ISO date/time; filters `capturedAt`                | —            |
| `hasGps`     | `true`                                             | `false`      |
| `camera`     | camera model substring                             | —            |
| `source`     | `filesystem`, `upload`, `s3`, `external`           | —            |
| `offset`     | ≥ 0                                                | `0`          |
| `limit`      | 1–100                                              | `40`         |

```json
{
  "items": [
    {
      "id": "da662adb-6ca5-48d4-b406-00b2b270ea03",
      "filename": "sunrise.jpg",
      "mimeType": "image/jpeg",
      "sizeBytes": 41357,
      "widthPx": 1600,
      "heightPx": 1000,
      "capturedAt": null,
      "importedAt": "2026-12-01T15:30:44.287Z",
      "cameraMake": "AlbumForge Test",
      "cameraModel": "Test Camera",
      "hasGps": false,
      "sourceType": "upload",
      "checksumSha256": "0c7b0a7…",
      "thumbnailUrl": "/api/v1/assets/da662adb…/thumbnail",
      "contentUrl": "/api/v1/assets/da662adb…/content"
    }
  ],
  "total": 6,
  "offset": 0,
  "limit": 40,
  "hasMore": false
}
```

### `POST /api/v1/assets/upload`

`multipart/form-data` with `file` (one image) and optional
`allowDuplicate=true`. Max size is `MAX_UPLOAD_MB` (default 50). Returns `201`
for a new asset, `200` with `duplicate: true` when the SHA-256 already exists.
Unsupported/corrupt images return `415 unsupported_image`; oversize returns `413`.

```bash
curl -F 'file=@sunrise.jpg' http://localhost:3000/api/v1/assets/upload
```

### `POST /api/v1/assets/import`

Copy one image from a configured read-only root into managed storage.

```json
{ "root": "photos", "path": "2024/beach.jpg", "allowDuplicate": false }
```

Returns the same `{ "asset": …, "duplicate": false }` shape. Traversal, absolute
paths and escaping symlinks are rejected; the final read uses `O_NOFOLLOW`.

### `GET /api/v1/assets/{id}`

Returns the asset summary plus `metadata` (capture date, camera, lens,
orientation, GPS). Missing assets return `404 not_found`.

### `GET /api/v1/assets/{id}/content`

Returns the original bytes with the stored MIME type. This is a proxy endpoint;
the original is never modified. `thumbnail` and `preview` return WebP
derivatives. Cache headers are `private`; authentication is still Phase 6.

### `POST /api/v1/assets/{id}/analyze`

Opt-in VLM analysis. Requires `AI_BASE_URL`, `AI_API_KEY`, and
`AI_VISION_MODEL`. Returns a validated object:

```json
{
  "analysis": {
    "orientation": "landscape",
    "subject_regions": [{ "type": "person", "bbox": [0.2, 0.1, 0.65, 0.9], "importance": 0.95 }],
    "crop_recommendation": {
      "x": 0.08,
      "y": 0,
      "width": 0.84,
      "height": 1,
      "aspect_ratio": 1.26
    },
    "confidence": 0.91,
    "reason": "Preserve the centred subject."
  },
  "cached": false,
  "model": "your-vision-alias"
}
```

Results are cached by asset checksum + prompt version + model in
`ai_analyses`; the second call returns `"cached": true`. Coordinates are
normalized to the original; invalid output is rejected with `502
ai_invalid_output`. The crop is advisory and is never applied automatically.

### `GET/PUT /api/v1/ai/settings`

Read or update the web-managed AI gateway configuration. `GET` returns the
public values plus `hasApiKey`; the key itself is never returned. `PUT` accepts
the fields shown in Settings and writes them to `app_settings`; stored values
override the corresponding `AI_*` environment defaults. The route also accepts
`{ "apiKey": "…" }` (write-only) and `{ "clearApiKey": true }`.

```bash
curl -s http://localhost:3000/api/v1/ai/settings | jq
curl -s -X PUT http://localhost:3000/api/v1/ai/settings \
  -H 'Content-Type: application/json' \
  -d '{"baseUrl":"http://litellm.example.com:4000/v1","visionModel":"GLM-5.3-Flash","textModel":"GLM-5.3-Flash"}'
```

### `GET /api/v1/ai/status`

Safe configuration summary: `configured`, provider, gateway **host only**,
vision/text model, structured-output flag, and Mastra agent IDs. No key.

### `POST /api/v1/ai/test`

Sends a tiny text prompt to `AI_TEXT_MODEL` to verify gateway connectivity.
Returns `{ "ok": true, "text": "OK", "model": "…" }`, or `503` when AI is not
configured.

## Security notes

- **Root id + relative path only.** The client never sends an absolute host
  path, and the server never returns one. `FILESYSTEM_ROOTS` paths are
  server-side configuration.
- **Containment.** The lexical target and its `realpath` must both stay inside
  the root. Escaping symlinks are hidden from listings and blocked on traversal.
- **Read-only browsing.** No endpoint writes to a configured photo root. Imports
  copy bytes into managed object storage; the source file stays untouched.
- **Managed content.** `/assets/{id}/content`, `/thumbnail`, and `/preview`
  serve managed storage only; they never expose a configured host path.
- **No authentication.** Every route is public to anyone who can reach the
  port. Run on a trusted network or behind a reverse proxy until Phase 6.
- **TOCTOU hardening.** Import reads open the final component with
  `O_NOFOLLOW` after realpath containment, closing the symlink-swap window for
  reads. Directory listing remains best-effort against local writers.
- **Uploads are buffered.** Files are read into memory up to `MAX_UPLOAD_MB`;
  streaming/multipart and direct-to-S3 presigned uploads are future work.

## Planned endpoints (not implemented)

| Method        | Path                            | Phase |
| ------------- | ------------------------------- | ----- |
| `POST`        | `/api/v1/assets/upload/presign` | 6     |
| `GET`/`POST`  | `/api/v1/projects`              | 3     |
| `GET`/`PATCH` | `/api/v1/projects/:id`          | 3     |
| `GET`/`POST`  | `/api/v1/projects/:id/pages`    | 3     |
| `POST`        | `/api/v1/assets/batch-analyze`  | 4     |
| `POST`        | `/api/v1/projects/:id/exports`  | 5     |
| `GET`         | `/api/v1/exports/:id`           | 5     |

These paths are indicative; the final routes will be documented when
implemented.
