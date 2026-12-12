# AlbumForge Studio

**AlbumForge is a photo album production tool, not a gallery.** It exists to
move photographs from a folder to a printed page: choose the keepers, set a real
physical size, crop with intent, arrange them in a print template, and export a
DPI-accurate file. Browsing is a means to that end, never the product.

AlbumForge is self-hosted and local-first. Originals are immutable, edits are
stored as recipes, layout geometry is in millimetres, and no photo bytes or
credentials leave the deployment unless you configure an AI gateway.

## Status

**Current (v0.2.0).** The repository contains a working Next.js application with
upload/import, EXIF, thumbnails, duplicate detection, a selectable library, album
and page APIs, physical layouts, a three-pane designer with a millimetre canvas,
a WebGL2 frame editor over a 2560 px proxy, per-frame edit recipes, Smart Enhance
suggestions, server proof with a CIEDE2000 report, print validation, 300 DPI page
rendering, PDF export, video highlight extraction, batch analysis and accelerator
capability detection. AI analysis is wired through the Vercel AI SDK and Mastra.

> **Security notice — no authentication yet.** AlbumForge is designed for a
> trusted LAN or a reverse proxy that provides authentication. Every API route is
> unauthenticated, including upload/import, delete, export and AI calls. Do not
> expose it directly to the public internet. The Compose file publishes only the
> app port by default; database and RustFS ports are closed unless you explicitly
> enable them.

| Area              | State                                                                                                                                                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application shell | Next.js 16 App Router, Astryx 0.7.19 chocolate theme, System/Light/Dark, English/简体中文                                                                                                                                    |
| Album designer    | Projects, pages, 10 built-in layouts, SVG canvas, text drag/resize (width+height)/wrap/clip, inline colour+size, bold/italic/auto-fit/z-order, rubber-band + shift multi-select, frame align/distribute, undo/redo, autosave |
| Photo editor      | WebGL2 preview, rotation/flip/crop, look recipe, per-frame proof                                                                                                                                                             |
| Smart Enhance     | Scene classification, recommended look/crop, editor suggestions, batch review                                                                                                                                                |
| Print export      | Validation, 300 DPI JPEG/PDF, sRGB/CMYK, vector text, crop marks, PDF boxes, background jobs, individual 4-inch/4R JPG ZIP (sync or background)                                                                              |
| Edit pipeline     | 2560 px proxy, `EditRecipeV1`, WebGL2 preview, frame recipes, proof + ΔE00                                                                                                                                                   |
| Database          | PostgreSQL 17, Drizzle schema, **12 tables**, six reviewed migrations                                                                                                                                                        |
| Storage           | Local disk and S3-compatible (RustFS/MinIO/AWS) behind one interface                                                                                                                                                         |
| Fonts             | Smiley Sans, Ma Shan Zheng, LXGW WenKai — SIL OFL 1.1; bundled and installed in Docker                                                                                                                                       |
| Photo roots       | Read-only, allow-listed roots; traversal and symlink escape blocked                                                                                                                                                          |
| APIs              | health, system, filesystem, assets, AI, albums/templates, print export, video/batch                                                                                                                                          |
| Quality           | Production build, lint, typecheck; **361 Vitest tests** in 37 files                                                                                                                                                          |
| Deployment        | Dockerfile, Compose (app + PostgreSQL + optional RustFS), `.env.example`, Makefile, CI                                                                                                                                       |
| Photo library     | Uploads, root import, EXIF, thumbnails/previews, duplicate detection, grid, multi-select                                                                                                                                     |
| Video moments     | Video import, poster, local analysis, audio/motion peaks, AI ranking, story pages                                                                                                                                            |
| Video batch       | Folder scan/import, sequential queue, pause/resume/cancel/retry, per-item progress                                                                                                                                           |
| Contact sheet     | Adaptive 2–9 frame grid with timestamp captions in canvas and print output                                                                                                                                                   |
| Product workflows | PDF/X preflight, FOGRA profiles, QR video links, advanced retouch ahead                                                                                                                                                      |

Phase status: [roadmap.md](./docs/roadmap.md). Phase 1 details:
[phase-1-report.md](./docs/phase-1-report.md). Current capability audit:
[capability-report.md](./docs/capability-report.md). AI/VLM setup: [ai-setup.md](./docs/ai-setup.md). GPU acceleration is optional: `GPU_BACKEND=auto`
probes CUDA/ROCm/OpenVINO/CoreML/DirectML and falls back to CPU.

## Tech stack

| Layer            | Technology                                                                 | Notes                                                 |
| ---------------- | -------------------------------------------------------------------------- | ----------------------------------------------------- |
| Framework        | Next.js 16.4.6 (App Router)                                                | Server Components + `src/app/api/v1` route handlers   |
| UI               | React 19.3.1, Astryx 0.7.17, `@astryxdesign/theme-chocolate`               | Pinned beta; components/tokens, no utility CSS        |
| Language         | TypeScript 6.0.3                                                           | `strict`, `noUncheckedIndexedAccess`                  |
| Database         | PostgreSQL 17                                                              | JSONB, `CHECK`, `numeric`, `timestamptz`              |
| ORM / migrations | Drizzle ORM 0.45, Drizzle Kit 0.31                                         | Generated SQL reviewed and committed                  |
| Validation       | Zod 4                                                                      | Environment and query validation; 422 error details   |
| Client data      | TanStack Query 5                                                           | Assets, readiness, system info                        |
| Object storage   | `@aws-sdk/client-s3`, local `fs`                                           | Presigned S3 GET/PUT; atomic local writes             |
| Image processing | `sharp` 0.35, `exifr` 7                                                    | Thumbnails, previews, EXIF; originals immutable       |
| Logging          | pino 10                                                                    | JSON logs, request ids, redaction                     |
| AI               | `ai` 7, `@ai-sdk/openai-compatible` 3, `@mastra/core` 1.86                 | LiteLLM/OpenAI-compatible VLM + `photo-analyst` agent |
| Edit pipeline    | 2560 px proxy, `EditRecipeV1`, WebGL2 preview, frame recipes, proof + ΔE00 |
| Testing          | Vitest 5                                                                   | Node environment, 31 files / 317 tests                |
| Lint / format    | oxlint, Prettier                                                           | `npm run lint`, `npm run format`                      |
| Deployment       | Docker, Docker Compose, GitHub Actions                                     | Single app container + PostgreSQL                     |

## Repository layout

```
.
├── src
│   ├── app
│   │   ├── (studio)                 # dashboard, library, albums, templates, settings
│   │   ├── api/v1                   # health, system, filesystem route handlers
│   │   ├── layout.tsx               # Astryx CSS, providers
│   │   └── not-found.tsx
│   ├── components                   # PageFrame, PageHeader, SidebarNav, StudioIcon
│   ├── features/system              # client hooks + live status panel
│   ├── features/library             # upload, grid, selection, root import
│   ├── features/albums              # album list + three-pane designer
│   ├── lib/edit                     # proxy, recipe, proof, ΔE00
│   ├── lib/albums                   # project/page services + built-in layouts
│   ├── lib
│   │   ├── api-types.ts             # shared response contracts
│   │   ├── api/client.ts            # typed fetch + ApiError
│   │   ├── config/env.ts            # Zod-validated environment
│   │   ├── db/{client,schema}.ts    # pg pool + 11-table schema
│   │   ├── assets/                  # import, image pipeline, asset repository
│   │   ├── fs/                      # sandboxed filesystem browser
│   │   ├── http/                    # apiRoute wrapper + query parsing
│   │   ├── print/units.ts           # mm, DPI, fit and crop geometry
│   │   ├── storage/                 # provider interface, local, S3
│   │   ├── ai/                      # VLM provider, schema, analysis cache
│   │   └── system/info.ts
│   ├── mastra/                      # photo-analyst agent
│   └── astryx-themes.ts
├── drizzle                          # committed SQL migrations + meta
├── scripts/migrate.mjs              # plain-ESM migration runner
├── tests                            # Vitest suite
├── docker/entrypoint.sh             # chown storage, migrate, drop privileges
├── docs                             # architecture, data model, print spec, API, AI setup, ADRs
├── data/photos                      # default host photo root (empty)
├── public/favicon.svg
├── .env.example
├── Dockerfile
├── docker-compose.yml               # published image
├── docker-compose.dev.yml           # local build override
├── Makefile
├── drizzle.config.ts
├── next.config.ts
├── vitest.config.ts
└── package.json
```

## Quick start

### Prerequisites

- **Node.js 22.13+** (`package.json` `engines`); Node 24 LTS is what the
  Dockerfile and CI use and is recommended.
- **PostgreSQL 17** reachable at `DATABASE_URL`. The example uses
  `postgresql://albumforge@localhost:5432/albumforge`; set a password or use
  peer/trust authentication for host development.
- Optional: Docker + Compose for the container path; RustFS/MinIO/S3 for the
  `s3` storage backend.

### Local development

```bash
cp .env.example .env
mkdir -p data/storage data/photos
npm install --include=dev
npm run db:migrate
npm run dev
```

Open <http://localhost:3000>.

`--include=dev` is required in this environment because npm omits dev
dependencies by default; `db:migrate`, `build` and the test suite need them. The
`mkdir` step creates the local storage root; `/api/v1/health/ready` requires
`STORAGE_LOCAL_ROOT` to exist and be writable.

The `.env.example` photo root points at `/photos` because that is the Docker
bind mount. For host development, edit `FILESYSTEM_ROOTS` to a local folder:

```dotenv
FILESYSTEM_ROOTS=[{"id":"photos","label":"Photo Library","path":"./data/photos","readOnly":true}]
```

Restart the app after changing environment values. Configuration is validated
once at process start; invalid JSON or duplicate root ids stop startup with a
clear error.

### Docker Compose

```bash
cp .env.example .env
# set POSTGRES_PASSWORD in .env — Compose refuses to start without it
docker compose up -d
```

This pulls `ghcr.io/dingdayu/album-forge:latest` and starts it next to
PostgreSQL 17. The app entrypoint applies committed migrations and then starts
the standalone Next.js server. Data persists in the `db_data` and `storage_data`
volumes. The host photo folder is mounted **read-only** at `/photos`; set
`PHOTOS_DIR` to your library and `APP_PORT` to change the published port. Set
`IMAGE_TAG=0.2.0` in `.env` to pin a release instead of tracking `latest`.

To build the image from this checkout instead of pulling it, add the dev
override:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

Optional RustFS (S3-compatible local object storage):

```bash
docker compose --profile s3 up -d
```

Then set `STORAGE_BACKEND=s3`, `S3_ENDPOINT_URL=http://rustfs:9000`,
`S3_BUCKET=albumforge`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` in
`.env`, and recreate the app. RustFS host ports are commented out by default;
the app reaches it over the Compose network. See `.env.example` for the full
list.

```bash
docker compose logs -f app
docker compose down
```

### Prebuilt image

Version tags publish a multi-arch image (`linux/amd64`, `linux/arm64`) to
GitHub Container Registry, and `docker compose up -d` uses it:

```bash
docker pull ghcr.io/dingdayu/album-forge:latest
# newest main build:
docker pull ghcr.io/dingdayu/album-forge:canary
# pin a release instead of tracking latest:
docker pull ghcr.io/dingdayu/album-forge:0.2.0
```

Every push to `main` publishes `canary` plus the commit SHA through
`docker.yml`; pull requests only build. The `Release image` workflow publishes
version tags on `v*` tags and moves `latest` to that release.

### Useful Make targets

```bash
make install      # npm ci --include=dev
make dev          # npm run dev
make check        # lint + typecheck + test + build
make up-image     # pull the published image and start
make up           # build locally (docker-compose.dev.yml) and start
make down         # stop containers, keep volumes
```

## Commands

| Command                | Purpose                                                  |
| ---------------------- | -------------------------------------------------------- |
| `npm run dev`          | Start Next.js in development                             |
| `npm run build`        | Production build (`output: 'standalone'`)                |
| `npm run start`        | Serve the production build                               |
| `npm run lint`         | oxlint                                                   |
| `npm run lint:fix`     | oxlint with fixes                                        |
| `npm run typecheck`    | `tsc --noEmit`                                           |
| `npm run test`         | Run Vitest once                                          |
| `npm run test:watch`   | Vitest watch mode                                        |
| `npm run format`       | Prettier write                                           |
| `npm run format:check` | Prettier check                                           |
| `npm run db:generate`  | Generate SQL from `src/lib/db/schema.ts` into `drizzle/` |
| `npm run db:migrate`   | Apply committed migrations (`scripts/migrate.mjs`)       |
| `npm run db:studio`    | Open Drizzle Studio                                      |

Migrations are never created automatically. Generate, **review the SQL**, commit
it, then apply it as a deploy step. The app process never issues DDL; the
container entrypoint runs `scripts/migrate.mjs` before starting the server.

## Photo roots and the security model

Photo roots are directories the backend is explicitly allowed to browse. They
are configured as JSON on one line:

```dotenv
FILESYSTEM_ROOTS=[{"id":"photos","label":"Photo Library","path":"/photos","readOnly":true},{"id":"archive","label":"Archive","path":"/mnt/archive","readOnly":true}]
```

| Field      | Rule                                                                   |
| ---------- | ---------------------------------------------------------------------- |
| `id`       | Lowercase slug, 1–32 chars, `[a-z0-9][a-z0-9_-]*`; duplicates rejected |
| `label`    | 1–80 chars, display only                                               |
| `path`     | Server-side path; may use `~`; never returned to the browser           |
| `readOnly` | Defaults to `true`; browsing is always read-only; imports copy bytes   |

Security model:

- The browser sends a **root id + relative POSIX path**. Absolute paths, `..`,
  backslashes and NUL bytes are rejected.
- The lexical target and its `realpath` must stay inside the configured root.
- Symlinks that escape the root are hidden from listings and blocked on access.
- `GET /api/v1/system/info` exposes only `{id,label,readOnly,available}` — never
  a host path, connection string or credential.
- Originals are immutable. Uploads/imports copy into managed storage; edits are
  transformation recipes, not overwritten pixels.
- Import reads open the final component with `O_NOFOLLOW` after realpath
  containment. Directory listing remains best-effort against a local writer.
- There is **no authentication yet**. Run on a trusted network or behind a
  reverse-proxy auth layer until Phase 6. Do not expose the port publicly.

See [architecture.md](./docs/architecture.md) for the full boundary model and
[api.md](./docs/api.md) for the endpoint contract.

## Appearance and interface language

- **System / Light / Dark** appearance is available from the context bar and
  **Settings → Appearance**. The choice is stored in a cookie and applied during
  SSR, so there is no first-paint flash; `color-scheme` follows the resolved
  mode.
- **English / 简体中文** is available from the context bar and
  **Settings → Language**. The locale is stored in an `albumforge-locale` cookie,
  initialised from `Accept-Language`, and reflected in `<html lang>`. A server
  render and a client switch use the same dictionary.
- Astryx's own component strings (file picker, selectors, pagination, and so on)
  are localized with the shipped locale catalogs through
  `InternationalizationProvider`, not by overriding component text one by one.
- Interface copy lives in `src/lib/i18n/messages/{en,zh-CN}.ts`. Adding a
  language means adding a catalog and a locale entry; no page is hard-coded to
  one language.
- API error messages are still English-only; the UI shows them verbatim when an
  endpoint fails.

## What is not implemented yet

| Capability                                                          | Phase |
| ------------------------------------------------------------------- | ----- |
| Batch upload progress, direct S3 presign, streaming uploads         | 2/6   |
| Resize snapping and richer inline typography                        | 3     |
| Custom template authoring, import/export of template documents      | 3     |
| PDF/X-4 preflight, FOGRA/GRACoL profiles, printer-specific marks    | 5     |
| Contact-sheet `contain`/custom fit, QR video links                  | 5/6   |
| Native video-input model adapter                                    | 6     |
| Authentication, authorisation, audit, rate limits, backups, metrics | 6     |

The library and album designer are functional; `/templates` is a live gallery of
the built-in layouts and can start an album from any of them. A custom template
editor and template document import/export are still ahead. AI analysis is
opt-in and returns validated subjects/crop recommendations; it does not apply
edits automatically. Individual photo prints are available from the export
dialog (4-inch 76.2 × 101.6 mm or 4R), one JPG per placed frame in a ZIP,
rendered synchronously or by a background job. Text boxes can be dragged on the
canvas and snap to page, margin, frame and text edges/centres; the inspector can
align a text box to the page. Text boxes resize on both axes, wrap and clip
consistently in canvas/JPEG/PDF, support `**bold**`, `*italic*`,
`{c:#hex}colour{/c}` and `{s:mm}size{/s}` markup, whole-box emphasis, auto-fit
font size that scales inline sizes proportionally, and per-text z-order. Drag on empty canvas or Shift-click to select
multiple frames; the toolbar aligns them to the page and distributes equal gaps
across the selection or the whole page. The template library also includes an exact
4-inch nine-grid whose openings match the print size.

## Documentation

| Document                                                                                 | Contents                                                                            |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [docs/architecture.md](./docs/architecture.md)                                           | Modular monolith, module map, request flow, storage, AI boundary, deployment        |
| [docs/data-model.md](./docs/data-model.md)                                               | ER diagram, all 12 tables, invariants, units, revisions, migrations                 |
| [docs/print-spec.md](./docs/print-spec.md)                                               | mm/DPI/bleed/safe, normalized frames, TemplateDefinition v1, crop order, pixel math |
| [docs/decisions.md](./docs/decisions.md)                                                 | ADR-1 … ADR-17 with alternatives and consequences                                   |
| [docs/roadmap.md](./docs/roadmap.md)                                                     | Phases 1–6, checklists, acceptance criteria, risks                                  |
| [docs/phase-3-plan.md](./docs/phase-3-plan.md)                                           | Phase 3 increment: proxy/recipe/proof, capabilities, album APIs, designer shell     |
| [docs/phase-3-report.md](./docs/phase-3-report.md)                                       | Phase 3 delivered state, verification, known limitations, next increment            |
| [docs/phase-5-report.md](./docs/phase-5-report.md)                                       | Print export v1: validation, DPI renderer, PDF/JPEG, known gaps                     |
| [docs/video-v1-report.md](./docs/video-v1-report.md)                                     | Video moments v1: import, analysis, review, story pages, limitations                |
| [docs/remaining-tasks.md](./docs/remaining-tasks.md)                                     | Prioritized backlog after video/font/print work                                     |
| [docs/print-color.md](./docs/print-color.md)                                             | sRGB ICC status, CMYK/PDF/X plan and preflight requirements                         |
| [docs/capability-report.md](./docs/capability-report.md)                                 | Current capability matrix and known gaps                                            |
| [docs/ui-inventory.md](./docs/ui-inventory.md)                                           | Page/interaction inventory and UI screenshots                                       |
| [docs/ai-setup.md](./docs/ai-setup.md)                                                   | VLM/LiteLLM checklist, env vars, verification, troubleshooting                      |
| [docs/phase-1-report.md](./docs/phase-1-report.md)                                       | Historical Phase 1 deliverables and verification                                    |
| [docs/api.md](./docs/api.md)                                                             | Base URL, error envelope, implemented endpoints, curl examples                      |
| [docs/research/README.md](./docs/research/README.md)                                     | Browser vs server vs GPU image-processing decision and phasing                      |
| [docs/research/ui-design.md](./docs/research/ui-design.md)                               | UI/interaction principles, appearance system, Phase 3 editor layout                 |
| [docs/research/video-highlights.md](./docs/research/video-highlights.md)                 | Video highlight extraction, story layouts, interaction and UI proposal (pending)    |
| [docs/research/browser-image-processing.md](./docs/research/browser-image-processing.md) | WebGL2/WebGPU/ML options, browser feasibility and benchmarks                        |
| [docs/research/gpu-image-processing.md](./docs/research/gpu-image-processing.md)         | GPU stacks, 像素蛋糕 benchmark, model licences, hardware sizing                     |

## Contributing and security

See [CONTRIBUTING.md](./CONTRIBUTING.md) for development setup, checks and pull
request expectations. Report vulnerabilities or leaked credentials privately
through [SECURITY.md](./SECURITY.md); do not open a public issue for them.

## License

AlbumForge Studio is licensed under the **GNU Affero General Public License
v3.0 only (AGPL-3.0-only)**. See [LICENSE](./LICENSE).

Third-party notices, including bundled fonts and the GPL ffmpeg binary, are in
[THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md).
