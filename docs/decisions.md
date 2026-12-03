# Architecture Decisions

Decisions are recorded in the lightweight ADR format: context, decision,
consequences, alternatives. Status is **accepted** unless stated otherwise.

---

## ADR-1 — One Next.js full-stack application instead of Python FastAPI + SPA

**Context.** AlbumForge is a single-user/self-hosted studio with a modest API
surface: configuration, library browsing, project CRUD, layout writes, AI proxy
and export jobs. The UI and API share the same domain types and validation
rules. Splitting into a Python API and a JavaScript SPA doubles deployment,
authentication and schema-definition work before the product has proven its
workflow.

**Decision.** Build the product as a Next.js 16 App Router application. Server
Components render the shell and data-backed pages; route handlers under
`src/app/api/v1` expose JSON; server-only domain modules live in `src/lib`.
TypeScript is the single language for UI, API and database schema.

**Consequences.**

- One build, one container, one origin, no CORS.
- Shared `src/lib/api-types.ts`; validation with Zod on the server.
- Image processing and PDF generation run in Node (`sharp`, a future PDF
  library), not Python/Pillow. This is acceptable at album scale but needs
  memory discipline.
- Long CPU/GPU work must move to a worker process rather than block requests
  (ADR-9).
- A future Python service for a specialised model remains possible behind the
  AI boundary, but is not the default.

**Alternatives.** FastAPI + React SPA (rejected: two runtimes, two deploy
pipelines, duplicated models); Next.js UI + separate Node API (rejected:
premature split); desktop Electron app (rejected: remote/self-hosted access and
backup story).

---

## ADR-2 — Astryx 0.7.17 pinned, chocolate dark theme, instead of Ant Design

**Context.** The studio needs a dense, professional dark UI with layout
primitives, navigation, tables/lists and consistent tokens. Ant Design is
mature but its default visual language is generic and its theming model would
be re-skinned anyway.

**Decision.** Use `@astryxdesign/core` and `@astryxdesign/theme-chocolate`,
both pinned to **0.7.17** (including the CLI). Compose pages from Astryx
components and templates, use the theme for palette/spacing changes, and avoid
`div`-based layout, raw hex/px and utility CSS. Follow the Astryx workflow in
`AGENTS.md`.

**Consequences.**

- Consistent components and tokens; no bespoke CSS framework.
- Astryx 0.7.17 is beta. APIs may change; upgrades must be deliberate and
  validated with `astryx upgrade --from 0.7.17 --apply`, a build, and visual
  review.
- The theme is a product asset: palette or density changes are theme edits, not
  page-level overrides.
- Contributors must learn Astryx prop conventions (`label`, `is*`/`has*`).
- Server Components pass serialisable icon names; client components resolve
  them (`StudioIcon`).

**Alternatives.** Ant Design (rejected: generic look, heavier theming work);
Material UI (rejected: mobile-first visual language); custom CSS (rejected:
accessibility and consistency cost).

**Upgrade policy.** Pin exact versions. Read the changelog, run
`astryx upgrade`, `npm run build`, `npm run typecheck`, `npm run test`, and
inspect the key screens before merging. Never float the version range.

---

## ADR-3 — Drizzle ORM with reviewed SQL migrations, not Prisma or Alembic

**Context.** The schema relies on PostgreSQL-specific features: `jsonb`,
`CHECK` constraints generated from TypeScript constant lists, unique indexes,
`numeric`, `bigint`, cascade rules and `timestamptz`. Migrations must
be reviewable by a human before they touch production data.

**Decision.** Define the schema in `src/lib/db/schema.ts` with Drizzle
(`drizzle-orm` + `drizzle-kit`). Generate SQL with `npm run db:generate`,
review and commit it under `drizzle/`, and apply it with
`scripts/migrate.mjs` (`npm run db:migrate`). The application never creates
tables at runtime.

**Consequences.**

- Full TypeScript inference from the schema; no code generation client step.
- SQL is the artefact of record; destructive changes are visible in review.
- `CHECK` constraints are authored in TypeScript but materialised as SQL, so
  enum changes require a migration that replaces the constraint.
- `drizzle-kit` does not produce down migrations; roll forward.
- `pg` and `pino` are marked `serverExternalPackages` in `next.config.ts`.
- The migration runner is plain ESM so production images need no TS loader.

**Alternatives.** Prisma (rejected: generated client, less direct control over
`CHECK`/JSONB SQL, heavier engine); Knex (rejected: weaker type inference);
SQLAlchemy + Alembic (rejected: second language/runtime, see ADR-1); raw SQL
only (rejected: no type-safe query layer).

---

## ADR-4 — PostgreSQL with JSONB for versioned layout documents

**Context.** Album composition mixes strongly relational structure (projects,
pages, frames, assets) with deeply nested, evolving documents (template
definitions, typography, borders, export settings). A fully normalised layout
schema would require a migration for every visual option.

**Decision.** Keep queryable entities relational and store versioned
composition documents in `jsonb` with a `schemaVersion`. Enumerations remain
`text` + `CHECK`. JSONB columns are validated in application code before write.

**Consequences.**

- Flexible visual options without schema churn.
- Referential integrity and ordering still enforced by PostgreSQL.
- JSONB is not self-validating; Zod (or equivalent) is mandatory at the service
  boundary. This validation layer is pending.
- Large documents are read/written whole; page-level layout should stay small.
- Queries can index JSONB expressions later if needed.

**Alternatives.** Fully normalised frame/text/style tables (rejected: migration
burden, awkward optional properties); MongoDB/document database (rejected:
weaker relational integrity, backups and joins); storing serialized blobs
(rejected: no queryability, no constraints).

---

## ADR-5 — Storage abstraction: local disk + S3/RustFS, presigned URLs, no binaries in the database

**Context.** Self-hosted users range from a single NAS to an S3-compatible
cluster. Original photos and exported PDFs are large. PostgreSQL is a poor
place for binaries: backups, replication and memory all suffer.

**Decision.** Define `StorageProvider` with `put/get/stat/delete/check`,
optional streaming, presigned download/upload, and implement local plus S3.
Store only `storage_backend`, `storage_key`, size, MIME and hashes in
PostgreSQL. Use presigned URLs for S3; serve local objects through an
authenticated same-origin proxy (Phase 2).

**Consequences.**

- Same domain code works on a laptop and on RustFS/MinIO/AWS.
- Local writes are atomic (temp file + rename) and confined to the storage root
  after symlink resolution.
- Local mode cannot presign; it returns `null` and must use a proxy endpoint
  that does not exist yet.
- S3 needs bucket CORS and careful presign expiry (default 900 s).
- Object keys are server-generated; clients never choose host paths.
- Deletion must be coordinated between the database row and the object; no
  orphan sweeper exists yet.

**Alternatives.** `bytea` in PostgreSQL (rejected: bloat, backup cost);
filesystem only (rejected: no horizontal/remote storage); direct client upload
to the app with no abstraction (rejected: locks users to one backend).

---

## ADR-6 — Sandboxed, read-only filesystem browser

**Context.** Users want to import from existing photo directories without
copying everything up front. Letting the browser submit arbitrary absolute
paths would turn the API into a file-disclosure primitive, especially once
remote access exists.

**Decision.** Configure an explicit allow-list of roots
(`FILESYSTEM_ROOTS`). Clients name a **root id + relative POSIX path** only.
Reject absolute paths, `..`, backslashes and NUL bytes; resolve `realpath` for
the root and target; require containment; hide symlinks that escape; browse
read-only. Imports copy into managed storage rather than editing roots.

**Consequences.**

- Host paths never cross the API boundary.
- A root can be mounted read-only in Docker, matching the security model.
- Symlink escape tests are part of the suite.
- A documented TOCTOU window remains between `realpath` validation and
  `readdir`/file read if a local attacker can modify the root. Phase 2 file
  reads will use `O_NOFOLLOW` (and open-then-verify) to close it.
- Root availability is reported as a boolean, not a path or error detail.

**Alternatives.** Accept absolute paths with a prefix check (rejected: weak
against symlinks and encoding tricks); rely only on OS permissions (rejected:
no application-level guarantee); copy all photos at setup (rejected: poor UX
for large libraries).

---

## ADR-7 — Normalized layout coordinates plus millimetres, never screen pixels

**Context.** A page is printed at a physical size. Storing pixel coordinates
from a browser canvas makes layouts depend on viewport, zoom and device pixel
ratio, and makes print output ambiguous.

**Decision.** Store page/bleed/safe margins and photo print sizes in
millimetres. Store frame positions as normalized `0..1` fractions of the page
trim box, and text positions relative to their parent page or frame. Derive
pixels only at render/export time from an explicit DPI. `src/lib/print/units.ts`
is the shared, framework-free conversion layer.

**Consequences.**

- The same layout renders correctly in a thumbnail, a full-screen editor and a
  300 DPI PDF.
- Frame geometry alone does not state the printed photo size; templates also
  store `photoWidthMm`/`photoHeightMm`.
- The database cannot enforce every geometric invariant (for example
  `x + width <= 1`); the database now enforces frame bounds (`ck_photo_frames_bounds`), and the service layer must too.
- Floating-point tolerance is required in comparisons (`1e-6` / `1e-9`).
- No screen-pixel values are ever persisted.

**Alternatives.** Canvas pixels at a fixed design resolution (rejected: zoom
and DPI coupling); physical millimetres for every frame too (rejected:
awkward responsive previews and page-size changes); percentage strings
(rejected: harder to validate and compute).

---

## ADR-8 — AI behind an OpenAI-compatible/LiteLLM interface with structured JSON and caching

**Context.** The product needs image understanding, subject detection, crop
suggestions, rotation hints and captions. Providers and self-hosted gateways
change quickly; sending user photos to an arbitrary SaaS by default is also a
privacy concern.

**Decision.** Talk to any OpenAI-compatible `/v1` endpoint, defaulting to a
self-hosted **LiteLLM** gateway. Require structured JSON, validate it with Zod,
re-check geometry deterministically, and cache results in `ai_analyses` keyed
by `(asset_id, kind, input_hash, provider, model)`. AI is advisory; it never
auto-applies edits, deletes photos or discards subjects. The Phase 2 increment
implements the first slice with **Vercel AI SDK 7** (OpenAI-compatible provider)
and **Mastra 1.86** (`photo-analyst` agent): `POST /assets/<id>/analyze`
returns validated subject regions and a crop recommendation, cached in
`ai_analyses`; `POST /ai/test` checks the text model. Batch work, other analysis
kinds and the review UI remain Phase 4.

**Consequences.**

- Provider swap is configuration, not a code rewrite.
- Self-hosted deployments can keep photos on the LAN.
- Structured output must be parsed defensively; models can return invalid
  JSON, out-of-range boxes or wrong units.
- Cache identity must include prompt version, model and normalised inputs;
  otherwise stale or mismatched results are reused.
- Failed analyses occupy the unique cache slot and need an explicit retry
  policy.
- Batch work needs a worker and concurrency limits (`AI_MAX_CONCURRENCY`).

**Alternatives.** Vendor SDKs per provider (rejected: lock-in, multiple
clients); free-form text prompts (rejected: unvalidatable); auto-apply crops
(rejected: destructive and unsafe); no cache (rejected: cost and latency).

---

## ADR-9 — Background work boundary: a future worker for AI and export

**Context.** AI batches and PDF/image export can take minutes and consume large
amounts of memory/CPU. Running them inside a Next.js request risks timeouts,
blocked event loops and lost work on restart.

**Decision.** Keep Phase 1 requests short. Persist work in `ai_analyses` and
`export_jobs` with explicit statuses. In a later phase, run a separate Node
worker process that claims queued rows, updates progress and writes outputs to
storage. The web process only enqueues and reads status.

**Consequences.**

- The request lifecycle stays bounded; restarts do not silently lose jobs.
- Status/progress are durable in PostgreSQL; no broker is required initially.
- Two processes share the same schema and storage; deployment must run both.
- The worker needs its own health check, graceful shutdown and concurrency
  limits.
- Until the worker exists, there is no way to run long jobs.

**Alternatives.** In-process `setTimeout`/fire-and-forget (rejected: loss on
restart, no backpressure); serverless queue (rejected: extra infrastructure
for a self-hosted product); synchronous export in the request (rejected:
timeouts, memory spikes).

---

## ADR-10 — Authentication deferred to Phase 6; same-origin, no CORS

**Context.** Phase 1 targets a single trusted operator on a private network.
Building accounts, sessions, roles and project ownership before the core
workflow exists would slow the product and risk designing the wrong permission
model.

**Decision.** Ship Phase 1 without authentication. Serve UI and API from the
same origin and do not add CORS. Treat the deployment as trusted-LAN only.
Defer authentication, authorisation and audit to Phase 6.

**Consequences.**

- Anyone who can reach the port can browse configured roots and read system
  information.
- The app must not be exposed to the public internet without a reverse-proxy
  auth layer.
- No CSRF protection is present because there are no cookie-authenticated
  mutations yet; this must be designed with auth.
- The filesystem allow-list limits blast radius but is not a substitute for
  access control.
- Future ownership columns and migration of existing projects must be planned
  before multi-user support.

**Alternatives.** Auth now (rejected: delays foundation, unclear roles);
HTTP basic auth in the app (rejected: weak UX/session model); rely on network
isolation forever (rejected: blocks remote access and multi-user use).

---

## ADR-11 — Single-container deployment rather than microservices

**Context.** The product is self-hosted, often by one person or a small studio.
Operational simplicity, backup/restore and upgradeability matter more than
independent scaling of components that do not yet exist.

**Decision.** Deploy one Next.js application container plus PostgreSQL; local
storage is a volume, and S3/RustFS is optional. Apply migrations as a deploy
step. Add a separate worker process only when AI/export work requires it
(ADR-9).

**Consequences.**

- Simple Compose topology, one app image, one health endpoint.
- Vertical scaling and a single failure domain; a crash affects UI and API
  together.
- The worker, when added, will share the image but run a different command.
- No service mesh, no inter-service auth, no distributed tracing.
- Long-running work must not be added to the web process.

**Alternatives.** Microservices per domain (rejected: operational overhead,
network boundaries, duplicated auth); Kubernetes-first (rejected: overkill);
separate UI/API containers (rejected: no benefit at this scale).

---

## ADR-12 — 3/4/5/6-inch conventions are represented as explicit millimetres

**Context.** Product language uses "3-inch", "4-inch", "5-inch" and "6-inch"
layouts. Those labels are ambiguous: 4-inch can mean 4 × 6 in (4R), 4 × 4 in,
or a regional convention; 6 × 4 in is the same physical size as 4R; portrait
and landscape labels do not disambiguate edges. The reference layout image was
not present in the repository.

**Decision.** Never store an inch label as geometry. Every template frame
declares `photoWidthMm` and `photoHeightMm`; every page declares millimetres.
Labels remain display metadata. The renderer derives pixels from DPI. Template
proportions are configurable until the reference is supplied.

**Consequences.**

- Unambiguous print output and validation.
- Template authors must supply two numbers, not one label.
- A future inch-based UI must map labels to explicit mm and show the resolved
  size.
- Seeding the initial template library requires a product decision on the
  intended mm values for each family (open).
- Importing third-party templates requires unit conversion and validation.

**Alternatives.** Store an inch label and convert at render (rejected:
ambiguous); assume a single canonical inch table (rejected: contradicts real
print conventions and the missing reference); store pixels (rejected: ADR-7).

---

## ADR-13 — One-click automatic enhancement is core; manual retouch is a later advanced module

**Context.** AlbumForge targets self-hosted family NAS users who expect a
"傻瓜式" result: import a folder, get sensible looks, better compositions and
clean faces without learning a retouching tool. It is not competing with
像素蛋糕, whose value is a manual studio retouch suite with per-export billing.

**Decision.** Build a one-click **Smart Enhance** pipeline: scene recognition →
versioned look (tone curve/LUT) → face/subject-aware crop/zoom → subtle
skin/blemish/eye cleanup → batch preview and approval. Manual makeup, body
reshaping, sky replacement and generative fill are **deferred to a later,
optional advanced-retouch module**, behind a lower-priority flag; they are not
Phase 3 work. Every accepted enhancement is stored as a recipe and re-rendered
by the server; nothing is baked into the original.

**Consequences.**

- The product stays focused on album composition and print quality.
- Auto-enhance needs a real family-photo corpus and a quality/identity bar.
- The UI needs before/after batch review, not a full retouch toolbox.
- AI output remains advisory until accepted; no auto-deletion or auto-discard
  of subjects.

**Alternatives.** Full manual retouch suite in Phase 3 (rejected: scope,
licensing and support cost; revisit as an advanced module); no auto-enhance
(rejected: fails the target user); generative "one-click" replacement
(rejected: print determinism and trust).

---

## ADR-14 — Project licence and background-removal model choice

**Context.** The project is open-source and self-hosted. Background removal can
use an AGPL-3.0 component or permissive models. Model weights often have
licences independent of their code.

**Decision.** Use **AGPL-3.0-only** for the AlbumForge project. Default
background removal is **MODNet (Apache-2.0)** on the server/GPU worker, with
**BiRefNet (MIT)** as a quality upgrade. The optional browser module may use
**IMG.LY background-removal (AGPL-3.0)**, disabled by default, with third-party
notices and source-availability compliance. If a permissive project is later
required, switch the project to **Apache-2.0** and ship only MODNet/BiRefNet.

**Consequences.**

- Network-hosted modifications must remain source-available under AGPL.
- Third-party licence notices and model provenance must be recorded.
- CodeFormer (non-commercial), RVM (GPL-3.0), AnimeGANv3 (custom) and
  CelebAMask-HQ-trained weights are excluded from the commercial/default path.
- A permissive dual-track is possible but requires removing AGPL modules.

**Alternatives.** Apache-2.0 project with MODNet only (simpler permissive
distribution, weaker network copyleft); MIT project (too permissive for a
self-hosted service); proprietary (rejected).

---

## ADR-15 — Acceleration is auto-detected with manual override and CPU fallback

**Context.** Self-hosters run AlbumForge on NAS boxes with no GPU, Intel/AMD
integrated graphics, Apple Silicon, or a server with NVIDIA/AMD GPUs. Hardcoding
CUDA excludes most home deployments. A GPU worker must remain optional.

**Decision.** Probe at runtime in this order: NVIDIA (`nvidia-smi`), AMD
(`rocm-smi`/`lspci`), Intel (`lspci`/OpenVINO), Apple (`system_profiler`/
CoreML), else CPU. Allow `IMAGE_ACCELERATOR=auto|nvidia|amd|intel|apple|cpu`.
Expose detected/selected providers through `/api/v1/system/capabilities` and
Settings. Every GPU task has a CPU path; the GPU worker is a separate, optional
container/process. The browser probes WebGL2 always and WebGPU optionally, but
editing must work without WebGPU.

**Consequences.**

- Import/view/export never depend on a GPU.
- Capability detection must run in the actual container (GPU passthrough may be
  absent even on a GPU host).
- Provider-specific model builds/version pinning are required (CUDA/cuDNN,
  ROCm, OpenVINO, CoreML).
- The UI must explain "CPU fallback" without implying failure.

**Alternatives.** Require CUDA (rejected: excludes most NAS users); browser-only
GPU (rejected: Safari/WebGPU gaps and original-size limits); no acceleration
(rejected: batch enhancement too slow).

---

## ADR-16 — Common input formats first; RAW via embedded preview, then LibRaw

**Context.** Family libraries mix iPhone HEIC/Display-P3, Android JPEG/HEIC,
DSLR JPEG and occasional RAW (CR2/CR3, NEF, ARW, DNG, RAF, ORF, RW2).

**Decision.** Ship JPEG, HEIC/HEIF, PNG, WebP and TIFF through the existing
sharp/libvips pipeline. For RAW, import the embedded JPEG preview first (fast
culling, album layout), keep the original immutable, and add optional LibRaw
full decode for print later. Preserve original colour profiles; convert the
browser proxy to sRGB and let the print renderer attach the chosen output
profile.

**Consequences.**

- HEIC/RAW support depends on the libvips/libheif/LibRaw build; the Docker
  image must be tested with a format corpus.
- Early RAW support is preview-quality; print from RAW requires the optional
  decoder.
- Mixed colour spaces (Display-P3/Adobe RGB) need explicit conversion tests.

**Alternatives.** JPEG-only (rejected: iPhone users); full RAW decoder in Phase
2 (rejected: complexity and image size); transcode originals (rejected:
immutability).

---

## ADR-17 — Print profiles and colour tolerances

**Context.** Consumer photo-book labs commonly accept sRGB JPEG/PDF; higher-end
labs may request CMYK with FOGRA/GRACoL/Japan Color profiles. Preview is an
approximate sRGB/Display-P3 canvas; print is authoritative.

**Decision.** Default export is **sRGB IEC61966-2.1, 300 DPI, PDF with embedded
profile**. Offer optional **FOGRA39**, **GRACoL 2013**, **Japan Color 2013** and
custom ICC profiles through a profile registry. Acceptance gates: preview vs
server proof **ΔE00 p95 ≤ 2.0, max ≤ 4.0**, geometry ≤ 0.25 px; proof vs
physical print **ΔE00 mean ≤ 3.0, p95 ≤ 5.0** (paper/printer dependent).
Effective-DPI warnings below 300, and below 200 for large formats.

**Consequences.**

- Soft proofing is approximate; a physical proof workflow remains necessary.
- ICC files and printer/paper combinations must be versioned and tested.
- The UI must not promise exact screen-to-print colour.
