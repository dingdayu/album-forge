# Architecture

AlbumForge Studio is a **modular monolith**: one Next.js application serves the
React UI and the `/api/v1` route handlers, and all persistent state lives in
PostgreSQL plus object storage. There are no microservices in Phase 1. The
architecture is organised so that a single background worker can be split out
later for AI batches and print exports without re-cutting the domain model.

Related documents: [data model](./data-model.md), [print specification](./print-spec.md),
[API reference](./api.md), [decisions](./decisions.md), [roadmap](./roadmap.md).

## 1. System shape

```mermaid
flowchart LR
  subgraph Browser
    UI[React 19 UI<br/>Server + Client Components]
  end

  subgraph Node["Single Node.js process (Next.js 16)"]
    RSC[Server Components<br/>pages in src/app]
    API[Route handlers<br/>src/app/api/v1]
    WRAP[apiRoute wrapper<br/>request id · errors · logs]
    LIB[Server-only domain libs<br/>src/lib]
  end

  subgraph Data
    PG[(PostgreSQL 17)]
    FS[(Mounted photo roots<br/>read-only)]
    ST[(Local volume or<br/>S3-compatible storage)]
    AI[OpenAI-compatible<br/>LiteLLM gateway]
  end

  UI -->|navigation / RSC payload| RSC
  UI -->|fetch /api/v1| API
  RSC --> LIB
  API --> WRAP --> LIB
  LIB --> PG
  LIB -->|browse only| FS
  LIB --> ST
  LIB -.->|future, structured JSON| AI
```

- **No CORS layer.** The UI and API are same-origin; the browser calls relative
  paths such as `/api/v1/system/info`.
- **No server-side secrets in the browser.** `env`, `db`, `health`, `fs`,
  `storage`, `logger` and `api-route` all import `server-only`.
  `src/lib/api-types.ts` is deliberately server-free and shared by both sides.
- **No binaries in PostgreSQL.** Image bytes belong in the storage provider;
  the database stores keys, hashes, geometry and metadata.

## 2. Module map

### UI modules

| Module                           | Route          | State (Phase 3)                                               | Target phase |
| -------------------------------- | -------------- | ------------------------------------------------------------- | ------------ |
| Dashboard                        | `/`            | Live status, Phase 3 workflow and capability summary          | 1 (done)     |
| Photo Library                    | `/library`     | Upload/import, EXIF, grid, selection, search/sort/lightbox    | 2 (done)     |
| Project Management ("My Albums") | `/albums`      | Real project list, search, create dialog                      | 3 (done)     |
| Album Designer                   | `/albums/[id]` | SVG page canvas, frame drag/resize, inspector, autosave       | 3 (done)     |
| Selection                        | —              | Multi-select in library; `album_project_assets` API not yet   | 2–3          |
| Template Manager                 | `/templates`   | Informational built-in families; no template editor           | 3 (partial)  |
| Image Editor                     | —              | Proxy + recipe + server proof; no WebGL/crop UI               | 3–4          |
| AI Assistant                     | —              | Analysis API + settings state; no batch review UI             | 4            |
| Export Preview                   | —              | Implemented (PDF/JPEG, crop marks, bleed)                     | 5            |
| Settings                         | `/settings`    | Runtime config, appearance, language, feature gates, API list | 1 (done)     |

All pages live under the `(studio)` route group, which does not affect URLs.
`(studio)/layout.tsx` provides the Astryx `AppShell` and sidebar. Pages are
Server Components by default; only `Providers`, `SidebarNav` and
`SystemStatusPanel` are Client Components.

### Backend domains

| Domain             | Location                                                       | State (Phase 3)                                                 | Target phase |
| ------------------ | -------------------------------------------------------------- | --------------------------------------------------------------- | ------------ |
| Filesystem Browser | `src/lib/fs/`                                                  | **Live**: roots, entries, sandboxing, pagination                | 1 (done)     |
| Asset              | `src/lib/assets/`, `photo_assets`, `photo_metadata`            | **Live**: upload/import, SHA-256, EXIF, derivatives, list       | 2 (done)     |
| Image Processing   | `src/lib/assets/image.ts`, `src/lib/edit/`                     | **Live**: thumbnails/previews, 2560 proxy, recipe render, proof | 2–3          |
| Project            | `src/lib/albums/`, `album_projects`, `album_pages`             | **Live**: CRUD, revision, page layout transactions              | 3 (done)     |
| Layout             | `photo_frames`, `text_elements`, `src/lib/albums/templates.ts` | **Live** frames + 10 built-ins; text editor                     | 3 (partial)  |
| AI                 | `src/lib/ai/`, `src/mastra/`, `ai_analyses`                    | **Live** opt-in analysis; mock VLM verified                     | 4 (partial)  |
| Capabilities       | `src/lib/system/capabilities.ts`                               | **Live**: runtime, sharp, accelerator detection                 | 3 (done)     |
| Export             | `export_jobs`, `src/lib/export/**`                             | Renderer, PDF, crop marks/bleed, background worker              | 5            |

## 3. Request flow: browsing a photo root

This is the only data-bearing read path implemented today. It shows the
pattern every future route is expected to follow.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant R as Route handler<br/>/api/v1/filesystem/entries
  participant W as apiRoute wrapper
  participant Q as parseQuery (Zod)
  participant F as FilesystemBrowser
  participant E as env (server-only)
  participant OS as Mounted filesystem

  B->>R: GET /api/v1/filesystem/entries?root=photos&path=2024
  R->>W: handler(request, { requestId })
  W->>W: reuse X-Request-ID (max 128) or generate UUID
  W->>Q: parse and validate query
  Q-->>W: typed query, or ZodError → 422
  W->>F: browse(root, path, options)
  F->>E: look up root id → configured path
  E-->>F: server-side path (never returned)
  F->>F: normalize relative path (reject absolute, .., NUL, backslash)
  F->>OS: realpath(root) + realpath(target) + containment check
  F->>OS: readdir(withFileTypes) + stat/lstat each entry
  OS-->>F: dirents and metadata
  F->>F: hide escaping symlinks · filter · sort · slice page
  F-->>W: DirectoryListing
  W->>W: set X-Request-ID, Cache-Control: no-store, log request.completed
  W-->>B: 200 application/json
```

Failure path: `AppError` subclasses map to `{ error: { code, message, details,
request_id } }`; `ZodError` maps to `422 validation_error`; anything else is
logged and returned as `500 internal_error` without a stack trace.
`FilesystemBrowser` resolves the configured path, then requires both the
lexical target and its `realpath` to stay inside the root. Symlinks inside the
root that point outside are omitted from listings and cannot be traversed.

## 4. Storage abstraction

`src/lib/storage/types.ts` defines the contract:

```ts
interface StorageProvider {
  readonly kind: 'local' | 's3';
  check(): Promise<void>;
  put(key: string, data: Uint8Array, contentType?: string): Promise<StoredObject>;
  get(key: string): Promise<Uint8Array>;
  getStream?(key: string): Promise<Readable>;
  stat(key: string): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
  createDownloadUrl(key: string, expiresInSeconds?: number): Promise<string | null>;
  createUploadUrl(key: string, options?): Promise<PresignedUpload | null>;
  close?(): Promise<void>;
}
```

A lazy singleton in `src/lib/storage/index.ts` selects the backend from
`STORAGE_BACKEND`.

| Backend           | Behaviour                                                                                                                                                           | Limits                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `local` (default) | Files under `STORAGE_LOCAL_ROOT`; atomic writes via temp file + rename; `realpath` checks on read/write/delete; `check()` verifies the root is a writable directory | No presigned URLs (`null`); a content proxy endpoint is planned for Phase 2               |
| `s3`              | S3-compatible client (RustFS, MinIO, AWS); path-style addressing by default; presigned GET and PUT with 900 s default expiry                                        | Requires bucket + credentials/credential chain; not yet integration-tested against RustFS |

Object keys are validated by `normalizeObjectKey` (relative, no `..`, no
backslash, no NUL, max 1024 characters). `buildObjectKey(prefix, ...parts)`
exists for server-generated namespacing. **The browser never receives host
paths or raw bucket keys**; eventually it will receive short-lived presigned
URLs (S3) or same-origin proxy URLs (local).

Presigned uploads are the intended upload path for S3. Local uploads will go
through the Node process so storage credentials and paths never reach the
client. Neither upload route exists yet.

## 5. AI boundary

AI is deliberately isolated behind an OpenAI-compatible HTTP interface so a
self-hosted **LiteLLM** gateway, vLLM, Ollama with an OpenAI shim, or a hosted
provider can be swapped without changing domain code.

Implementation (Phase 2 increment):

| Layer         | Package / file                                                 | Role                                                           |
| ------------- | -------------------------------------------------------------- | -------------------------------------------------------------- |
| Model access  | `ai` 7, `@ai-sdk/openai-compatible` (`src/lib/ai/provider.ts`) | OpenAI-compatible provider with structured-output support      |
| Agent runtime | `@mastra/core` 1.86 (`src/mastra/**`)                          | `photo-analyst` agent; multimodal message + `structuredOutput` |
| Contract      | Zod (`src/lib/ai/schemas.ts`)                                  | Subject boxes, crop geometry, confidence, reason               |
| Orchestration | `src/lib/ai/photo-analysis.ts`                                 | Image resize, timeout/retries, cache lookup/write              |
| Cache         | `ai_analyses`                                                  | Reuse by asset checksum + prompt version + provider + model    |

Configuration (`src/lib/config/env.ts`):

| Variable                         | Purpose                                                               |
| -------------------------------- | --------------------------------------------------------------------- |
| `AI_PROVIDER`                    | `openai-compatible` (currently the only adapter)                      |
| `AI_BASE_URL`                    | OpenAI-compatible base URL, e.g. `http://litellm.example.com:4000/v1` |
| `AI_API_KEY`                     | Gateway key; server-only                                              |
| `AI_VISION_MODEL`                | Model for image understanding                                         |
| `AI_TEXT_MODEL`                  | Optional text-only model / connectivity check                         |
| `AI_TIMEOUT_SECONDS`             | Per-request timeout, default 60                                       |
| `AI_MAX_CONCURRENCY`             | Reserved for batch work, default 4                                    |
| `AI_MAX_RETRIES`                 | Retries, default 2                                                    |
| `AI_SUPPORTS_STRUCTURED_OUTPUTS` | Send native `json_schema` when supported                              |
| `AI_IMAGE_MAX_DIMENSION`         | Longest edge of the JPEG sent to the VLM, default 1568                |

`aiConfigured` is true only when base URL, API key and vision model are all
present. `GET /api/v1/ai/status` exposes a safe summary; the key never reaches
the browser or logs.

Implemented call contract:

1. `POST /api/v1/assets/<id>/analyze` loads the original bytes and checks the
   cache by `(asset_id, kind, input_hash, provider, model)`.
2. The image is auto-oriented, resized to `AI_IMAGE_MAX_DIMENSION`, encoded as
   JPEG, and sent to the Mastra agent as a data URL with a versioned prompt.
3. The agent requests `structuredOutput` with `photoAnalysisSchema`.
4. Zod validates shape/ranges; `isValidNormalizedCrop` independently rejects
   out-of-bounds or non-finite crop geometry. Invalid output returns `502
ai_invalid_output` and is never applied.
5. Success is stored in `ai_analyses` with confidence and provider metadata;
   the second identical call returns `cached: true`.
6. Applying a suggestion is intentionally absent: a future accepted crop will
   create a `photo_transformations` row with `is_ai_generated = true` and
   `ai_analysis_id` set. The original asset is never modified.

`POST /api/v1/ai/test` uses the AI SDK text model to verify gateway
connectivity. Mastra's own memory/storage is not used: analyses are persisted in
PostgreSQL (`ai_analyses`), so the runtime uses Mastra's in-memory fallback
without relying on it for durability. Batch analysis, rotation, captions/OCR,
grouping, and the review UI remain Phase 4 work. AI output is advisory: it must never auto-delete a
photo, auto-discard detected subjects, or overwrite a user's crop.

## 5.5 Automatic enhancement and acceleration

One-click enhancement is a product requirement, not a retouch suite. The
pipeline is server-authoritative and recipe-based:

```
original → proxy (2560 px sRGB) → browser preview / recipe
                                   │
server: scene classifier → look (curve/LUT) → face/subject crop geometry
        → optional face detail cleanup → preview/approval → rendered recipe
```

- **Scene/look** is deterministic once accepted: a scene label selects a
  versioned look; the server applies it from the original. No generative
  content is inserted into the print path.
- **Composition fix** uses face/subject boxes plus deterministic
  `isValidNormalizedCrop`/`fitRect` geometry; the dominant subject is never
  discarded without an explicit user choice.
- **Face detail cleanup** uses conservative defaults and human approval. It is
  optional and can be disabled entirely.
- **Acceleration abstraction** selects an execution provider at runtime:
  NVIDIA (CUDA/TensorRT), AMD (ROCm/DirectML), Intel (OpenVINO/DirectML),
  Apple (CoreML/Metal), or CPU. `IMAGE_ACCELERATOR=auto` probes the host;
  a manual override exists; every path has a CPU fallback. The detected
  providers are exposed through a capability endpoint and Settings.
- **Browser** uses WebGL2/WebGPU only for preview and optional face landmarks;
  mobile is view-only. Browser ML never gates import, viewing or export.

## 6. Data and security boundaries

| Boundary         | Rule                                                           | Enforcement                                                                   |
| ---------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Server-only code | Browser bundles must not import env, DB, FS, storage or logger | `import 'server-only'` at module top                                          |
| Host filesystem  | Client names a root id + relative POSIX path only              | `FilesystemBrowser` validation, `realpath` containment                        |
| Originals        | Immutable; edits are recipes                                   | `photo_assets` stores the original; `photo_transformations` stores parameters |
| Layout           | No screen pixels                                               | mm columns + normalized `0..1` geometry; pixels derived from DPI              |
| Binaries         | Never in PostgreSQL                                            | Storage keys in `photo_assets` / `export_jobs`                                |
| Secrets          | Never logged or returned                                       | pino redaction + `sanitizeErrorMessage`                                       |
| HTTP             | No framing, no MIME sniffing, same-origin referrers            | `next.config.ts` headers                                                      |
| Authentication   | **Not implemented**                                            | Phase 6; deploy only on a trusted network until then                          |

`GET /api/v1/system/info` is the only configuration surface exposed to the
browser: app version, environment name, storage backend kind, `aiConfigured`,
and root `{id,label,readOnly,available}` records. It never contains paths,
connection strings or credentials.

## 7. Observability

- **Structured logs.** `pino` emits one JSON object per line with
  `service: "albumforge"` and ISO timestamps. `LOG_LEVEL` defaults to `info`.
- **Redaction.** `authorization` headers and `*.apiKey` / `*.secretAccessKey`
  fields are censored as `[redacted]`.
- **Request correlation.** Every route runs through `apiRoute`, which accepts an
  incoming `X-Request-ID` (truncated to 128 characters) or generates a UUID,
  returns it in the response header and includes it in the error envelope.
- **Access log.** One `request.completed` line per request with `requestId`,
  `method`, `path`, `status` and `durationMs`.
- **Health.** `live` is dependency-free; `ready` checks PostgreSQL (`select 1`)
  and the active storage backend in parallel, each with
  `DB_HEALTH_TIMEOUT_MS` (default 3000 ms). `ready` returns `200` when both are
  `ok` and `503` otherwise, with the same body shape.
- **Not present yet:** metrics, tracing, alerting, audit logs, per-route rate
  limiting.

## 8. Deployment topology

```mermaid
flowchart TB
  B[Browser] -->|HTTP :3000| APP[Next.js app<br/>one Node process]
  APP --> PG[(PostgreSQL 17<br/>persistent volume)]
  APP -->|STORAGE_BACKEND=local| VOL[(Storage volume)]
  APP -.->|STORAGE_BACKEND=s3| RFS[(RustFS / S3<br/>optional profile)]
  APP -.->|future AI calls| LLM[LiteLLM gateway]
  APP -.->|queued export_jobs / ai_analyses| W[Future worker process]
  W -.-> PG
  W -.-> RFS
  W -.-> LLM
```

Phase 1 is a single application container plus PostgreSQL; RustFS is optional.
The Next.js build uses `output: 'standalone'`, so the runtime image can ship the
compiled server without the full toolchain. The app process never creates
tables: `scripts/migrate.mjs` applies committed migrations as a deploy step, and
the container entrypoint invokes it before starting `server.js`.

The future worker is a **process boundary**, not a new database: it will claim
`export_jobs` rows in `queued` state and run long AI/export work outside the
request lifecycle. No queue broker is required initially; PostgreSQL row
locking is sufficient at this scale.

## 9. Current limitations and technical risks

| Area             | Limitation / risk                                                                                                                   | Mitigation / phase                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Authentication   | Every route is unauthenticated                                                                                                      | Phase 6; trusted LAN / reverse-proxy auth interim   |
| FS sandbox       | Documented TOCTOU window: a local writer could swap a symlink between `realpath` and `readdir`                                      | Phase 2 file reads with `O_NOFOLLOW`                |
| FS sandbox       | Node process must be able to read every configured root; container mounts must match                                                | Deployment docs, read-only mounts                   |
| Content delivery | API proxies original/thumbnail/preview bytes; no authenticated/presigned delivery, and large objects are buffered                   | Auth + streaming/presign in Phase 6                 |
| Uploads          | Upload/import endpoints work; local `put` buffers whole objects in memory and browser S3 presign is not exposed                     | Streaming/multipart in Phase 6                      |
| Image pipeline   | Thumbnails, previews and EXIF are implemented; HEIC/AVIF/RAW depends on the libvips build and no fixture corpus exists              | Format matrix + test corpus in Phase 2/6            |
| Schema           | JSONB documents are not validated by PostgreSQL; frame bounds are DB-enforced, while template/photo-mm semantics remain app-level   | Zod validators + service layer in Phase 3           |
| Concurrency      | `revision` exists but no write API uses it yet                                                                                      | Phase 3 optimistic update pattern                   |
| AI               | One opt-in vision analysis path (AI SDK + Mastra) with retries/cache; no batch worker, prompt registry, captions/OCR, or review UI  | Phase 4                                             |
| Export           | Renderer, PDF, crop marks/bleed, sRGB OutputIntent and background jobs implemented; no CMYK/PDF-X or vector text                    | Phase 5/6                                           |
| Storage          | S3 path and key prefixes are implemented but lack live integration tests against RustFS/MinIO                                       | RustFS test profile; Phase 2 upload/download routes |
| UI library       | Astryx 0.7.17 is beta and pinned                                                                                                    | Upgrade deliberately; see ADR-2                     |
| Operations       | No rate limits, metrics, tracing or backup automation                                                                               | Phase 6                                             |
| Deployment       | Compose/Docker/CI assets are present and `docker compose config` validates, but the stack has not been executed in this environment | Deployment verification                             |
