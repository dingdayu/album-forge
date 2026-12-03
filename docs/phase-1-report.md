# Phase 1 Report — Foundation

**Date:** 2026-12-01
**Application version:** 0.1.0
**Scope:** validated foundation for a self-hosted photo album production tool.
No photo import, editor, AI calls or export rendering are included.

## 1. Deliverables

| Area          | Delivered                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Application   | Next.js 16.4.6 App Router, React 19.3.1, TypeScript 6.0.3 strict, `output: 'standalone'`                                                     |
| UI            | Astryx 0.7.17 + chocolate dark theme; app shell, sidebar, dashboard, photo library, albums, templates, settings, 404                         |
| API           | `/api/v1` index, health live/ready/version, system info, filesystem roots/entries                                                            |
| Validation    | Zod environment schema + query validation, uniform error envelope                                                                            |
| Database      | PostgreSQL 17 schema with 11 tables, FKs, unique indexes, `CHECK` constraints; two reviewed migrations                                       |
| Migrations    | Drizzle Kit generation + plain-ESM runner (`scripts/migrate.mjs`), no runtime DDL                                                            |
| Storage       | `StorageProvider` abstraction; local disk and S3-compatible (RustFS/MinIO/AWS) implementations; presigning                                   |
| Filesystem    | Sandboxed, read-only root browser with traversal/symlink protection, filtering, sorting, pagination                                          |
| Observability | pino JSON logs, request correlation, access log, redacted secrets, health/readiness                                                          |
| Security      | `server-only` boundaries, host-path non-disclosure, secure HTTP headers, credential sanitisation                                             |
| Tests         | 9 Vitest files, **65 passing tests** (61 at Phase 1 sign-off; 4 hardening tests added)                                                       |
| Deployment    | Dockerfile (multi-stage, non-root, standalone), Compose (app + PostgreSQL 17 + optional RustFS), `.env.example`, Makefile, GitHub Actions CI |
| Documentation | README, architecture, data model, print spec, decisions, API, roadmap, this report                                                           |

## 2. Architecture summary

AlbumForge Studio is a **single Next.js application** (UI + route handlers) with
server-only domain modules. PostgreSQL stores relational entities and versioned
JSONB layout documents. Image bytes live in local or S3-compatible object
storage, never in the database.

```
Browser (same origin)
   │
   ├── Server Components ──► src/lib (server-only)
   └── fetch /api/v1 ──► apiRoute ──► domain libs
                                          ├── PostgreSQL (pg + Drizzle)
                                          ├── filesystem roots (read-only)
                                          └── storage (local or S3)
```

Key boundaries:

- `env`, `db`, `fs`, `storage`, `health`, `logger` and `api-route` import
  `server-only`; `src/lib/api-types.ts` is safe for the browser.
- Clients identify a filesystem root by id and a **relative** path; host paths
  are never returned.
- Originals are immutable; edits are transformation recipes.
- Layout is millimetres + normalized `0..1` geometry; pixels are derived from
  DPI at render time.
- AI is not called yet. The OpenAI-compatible/LiteLLM configuration and
  `ai_analyses` cache schema are ready.

See [architecture.md](./architecture.md) and [data-model.md](./data-model.md).

## 3. Directory tree

```
album-forge/init
├── src
│   ├── app
│   │   ├── (studio)
│   │   │   ├── layout.tsx              # AppShell + sidebar
│   │   │   ├── page.tsx                # dashboard
│   │   │   ├── library/page.tsx        # Phase 2 placeholder + roots
│   │   │   ├── albums/page.tsx         # Phase 3 placeholder
│   │   │   ├── templates/page.tsx      # Phase 3 placeholder
│   │   │   └── settings/page.tsx       # runtime summary
│   │   ├── api/v1
│   │   │   ├── route.ts
│   │   │   ├── health/{live,ready,version}/route.ts
│   │   │   ├── system/info/route.ts
│   │   │   └── filesystem/{roots,entries}/route.ts
│   │   ├── layout.tsx                  # html shell, Astryx CSS
│   │   ├── providers.tsx               # Theme, LinkProvider, React Query
│   │   └── not-found.tsx
│   ├── components                       # PageFrame, PageHeader, SidebarNav, …
│   ├── features/system                  # React Query hooks + status panel
│   ├── lib
│   │   ├── api-types.ts                 # shared response contracts
│   │   ├── api/client.ts                # typed fetch + ApiError
│   │   ├── app-meta.ts
│   │   ├── config/env.ts                # Zod-validated environment
│   │   ├── db/{client,schema}.ts        # pool + 11-table schema
│   │   ├── fs/{browser,index,paths}.ts  # sandboxed browsing
│   │   ├── http/{api-route,query}.ts    # wrapper + query parsing
│   │   ├── print/units.ts               # mm / DPI / geometry primitives
│   │   ├── storage/{types,local,s3,index}.ts
│   │   ├── system/info.ts
│   │   ├── errors.ts, health.ts, logger.ts
│   │   └── query/client.ts
│   └── astryx-themes.ts
├── drizzle
│   ├── 0000_overjoyed_diamondback.sql
│   ├── 0001_rainy_bulldozer.sql
│   └── meta/
├── scripts/migrate.mjs
├── tests
│   ├── api.test.ts
│   ├── config.test.ts
│   ├── fs-browser.test.ts
│   ├── schema.test.ts
│   ├── storage-local.test.ts
│   ├── units.test.ts
│   ├── setup.ts
│   └── stubs/server-only.ts
├── docker/entrypoint.sh
├── docs/                               # this documentation set
├── data/photos/                        # default local photo root (empty)
├── public/favicon.svg
├── .env.example
├── Dockerfile
├── docker-compose.yml
├── Makefile
├── .github/workflows/ci.yml
├── drizzle.config.ts
├── next.config.ts
├── tsconfig.json
├── vitest.config.ts
└── package.json
```

## 4. Technology decisions

| Decision          | Choice                                         | Rationale                                                    |
| ----------------- | ---------------------------------------------- | ------------------------------------------------------------ |
| Application model | Next.js full-stack modular monolith            | One runtime/origin; shared types; no CORS; small ops surface |
| UI                | Astryx 0.7.17 + chocolate, pinned              | Dense studio components; theme-driven; accepted beta risk    |
| Database          | PostgreSQL 17                                  | JSONB, `CHECK`, `numeric`, strong integrity                  |
| ORM / migrations  | Drizzle + reviewed SQL                         | Type-safe schema, human-reviewable DDL, no runtime DDL       |
| Validation        | Zod 4                                          | Shared request/env validation; error issues map to 422       |
| Storage           | Local + S3-compatible behind `StorageProvider` | Self-hosted flexibility; no binaries in DB                   |
| Filesystem        | Allow-listed roots, relative paths, read-only  | Avoid path traversal and accidental modification             |
| Layout units      | mm + normalized `0..1` + DPI                   | Print fidelity independent of screen                         |
| Client data       | TanStack Query                                 | Polling readiness, retries, cache                            |
| Logging           | pino                                           | Structured JSON, redaction                                   |
| Tests             | Vitest                                         | Fast node-environment unit/API tests                         |
| Lint/format       | oxlint + Prettier                              | Fast checks; separate formatter                              |
| Deployment        | Single container + PostgreSQL; optional RustFS | Self-hosted simplicity                                       |

Full reasoning: [decisions.md](./decisions.md) (ADR-1 to ADR-12).

## 5. Deployment and configuration

All configuration is environment-driven and validated once at process start by
`src/lib/config/env.ts`. `.env.example` is the single reference; do not
duplicate values here.

| Group        | Main variables                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| Runtime      | `NODE_ENV`, `APP_ENV`, `LOG_LEVEL`                                                                           |
| Database     | `DATABASE_URL`, `DB_POOL_MAX`, `DB_CONNECT_TIMEOUT_MS`, `DB_HEALTH_TIMEOUT_MS`                               |
| Storage      | `STORAGE_BACKEND`, `STORAGE_LOCAL_ROOT`, `STORAGE_KEY_PREFIX` (applied by `PrefixedStorageProvider`), `S3_*` |
| Photo roots  | `FILESYSTEM_ROOTS` (JSON array on one line)                                                                  |
| AI           | `AI_BASE_URL`, `AI_API_KEY`, `AI_VISION_MODEL`, `AI_TEXT_MODEL`, timeouts/concurrency/retries                |
| Compose only | `APP_PORT`, `POSTGRES_*`, `PHOTOS_DIR`, `RUSTFS_*`                                                           |

### Docker topology

`docker-compose.yml` defines:

- `db` — PostgreSQL 17 Alpine, `db_data` volume, `pg_isready` health check.
- `app` — multi-stage Dockerfile, non-root `nextjs` user, `storage_data` volume,
  host photo library bind-mounted read-only at `/photos`, depends on healthy DB;
  the entrypoint applies migrations before starting `server.js`.
- `rustfs` — optional, `profiles: ["s3"]`, S3 API on `9000`, console on `9001`.

Commands:

```bash
cp .env.example .env                 # optional; Compose has defaults
docker compose up -d --build         # app + PostgreSQL
docker compose --profile s3 up -d --build   # optional RustFS
curl http://localhost:3000/api/v1/health/ready
```

The app container applies `scripts/migrate.mjs` at startup. Migrations are still
committed SQL and can be run separately with `npm run db:migrate`.

**Validation status:** the Docker assets are present and internally consistent
on inspection (service names, health checks, volumes, profile, entrypoint), and
`docker compose config` validates with exit code 0. The Compose stack was
**not executed in this environment** because no Docker daemon was available, so
image build/startup remains pending execution verification. CI
(`.github/workflows/ci.yml`) is defined but was not run here.

## 6. Database initialization and migration strategy

1. Start PostgreSQL 17 (local install or `docker compose up -d db`).
2. Set `DATABASE_URL`.
3. Run `npm run db:migrate` (or start the app container, whose entrypoint runs
   the same script).
4. `scripts/migrate.mjs` loads `.env.local` then `.env`, connects with a
   single-connection pool, applies pending files under `drizzle/` and records
   them in `drizzle.__drizzle_migrations`.
5. The app process never issues DDL at runtime; the container entrypoint runs
   the explicit migration script before starting the server.

The initial migration creates all 11 tables, 15 foreign keys, 13 indexes
(including unique page/frame/AI-cache indexes) and the `CHECK` constraints that
enforce enum values, positive dimensions, normalized geometry, crop bounds,
confidence, progress, orientation and text parentage.

Schema evolution is expand/contract: generate → review → commit → apply. Drizzle
does not generate down migrations; roll forward. See
[data-model.md](./data-model.md#8-migration-strategy).

## 7. Startup

### Local

```bash
npm install --include=dev
cp .env.example .env
mkdir -p data/storage data/photos
npm run db:migrate
npm run dev
```

Open <http://localhost:3000>. The default `.env.example` photo root points at
`/photos` for Docker; for host development change `FILESYSTEM_ROOTS` to:

```json
[{ "id": "photos", "label": "Photo Library", "path": "./data/photos", "readOnly": true }]
```

Node requirement: `package.json` declares `>=22.13`; Node 24 LTS is used by the
Dockerfile and CI and is recommended.

### Docker

```bash
cp .env.example .env
docker compose up -d --build
```

The app is published on `${APP_PORT:-3000}`. PostgreSQL data and local storage
persist in named volumes; the host photo directory is read-only.

## 8. Verification results

Environment: Linux 6.8, Node v24.21.0, npm 11.19.0. Commands were run from the
repository root on 2026-12-01.

| Check                   | Command                                                    | Result                                                                             |
| ----------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Lint                    | `npm run lint`                                             | Pass (oxlint, no findings)                                                         |
| Types                   | `npm run typecheck`                                        | Pass (`tsc --noEmit`)                                                              |
| Unit/API tests          | `npm run test`                                             | **65 passed / 65**, 9 files (61 at Phase 1 sign-off)                               |
| Production build        | `npm run build`                                            | Pass; 4 static routes, 7 dynamic API routes, dynamic `/library` and `/settings`    |
| Migration               | `npm run db:migrate` against PostgreSQL 17                 | Applied successfully during Phase 1 validation                                     |
| Enum/CHECK constraints  | SQL inspection after migration                             | Verified (status/category/kind/source/format, ranges, crop bounds, text parentage) |
| API smoke: live         | `GET /api/v1/health/live`                                  | `200`, `{status:"ok", service:"albumforge"}`                                       |
| API smoke: ready        | `GET /api/v1/health/ready`                                 | `200` with database + storage `ok`                                                 |
| API smoke: roots        | `GET /api/v1/filesystem/roots`                             | `200`, configured root listed                                                      |
| API smoke: entries      | `GET /api/v1/filesystem/entries?root=photos&path=`         | `200`, `DirectoryListing`                                                          |
| API smoke: traversal    | `path=../etc`                                              | `400 bad_request`                                                                  |
| API smoke: unknown root | `root=unknown`                                             | `404 not_found`                                                                    |
| API smoke: validation   | `limit=0`                                                  | `422 validation_error`                                                             |
| Degraded readiness      | Stop PostgreSQL, `GET /api/v1/health/ready`                | `503`, `database:error`, `storage:ok`; returns to `200` after restart              |
| UI render (Playwright)  | `/`, `/library`, `/albums`, `/templates`, `/settings`, 404 | All render; **no console errors**; mobile 390px drawer and sidebar collapse work   |
| Compose syntax          | `docker compose config` (default, `--profile s3`)          | Exit 0; image not built because no Docker daemon was available                     |

Test breakdown:

| File                               | Covers                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `tests/api.test.ts` (4)            | Liveness, request-id propagation, 422 envelope, 404 envelope                                             |
| `tests/config.test.ts` (7)         | Defaults, root parsing, duplicate ids, unsafe ids, booleans, S3 bucket requirement, AI configuration     |
| `tests/fs-browser.test.ts` (13)    | Path normalization/traversal, filtering, sorting/pagination, unicode, symlink escape, unavailable roots  |
| `tests/schema.test.ts` (4)         | All 11 tables, mm/normalized columns, checks, AI cache index                                             |
| `tests/storage-local.test.ts` (15) | Key validation, round-trip, atomic writes, idempotent delete, symlink writes/reads, health, presign null |
| `tests/storage-prefix.test.ts` (1) | `STORAGE_KEY_PREFIX` namespacing while exposing logical keys                                             |
| `tests/storage-s3.test.ts` (2)     | Path-style presigned GET/PUT, content-type header, expiry                                                |
| `tests/env-example.test.ts` (1)    | `.env.example` parses into a valid application configuration                                             |
| `tests/units.test.ts` (18)         | mm/inch/DPI, round-trip, invalid DPI, aspect ratio, contain/cover fit, crop validation                   |

> **Current suite (after Phase 3):** 317 tests in 31 files. The table below
> records the Phase 1 sign-off snapshot (65/9) and is kept for history.

**Reproduction note:** final verification was run against a local PostgreSQL 17
instance (via `pgserver`, because no Docker daemon is available here) and the
production build. Migrations `0000` and `0001` were applied, the HTTP smoke rows
were executed live, and the degraded-readiness path was verified by stopping and
restarting PostgreSQL. The UI was rendered in headless Chromium at 1440×1600 and
390×1500. The Compose stack itself was not started; only its configuration was
validated. To reproduce end to end: start PostgreSQL, run `npm run db:migrate`,
then `npm run dev` (or `docker compose up -d --build` on a Docker host).

## 9. Remaining technical decisions

| Topic                       | State                                                                                  | Needed by                |
| --------------------------- | -------------------------------------------------------------------------------------- | ------------------------ |
| Reference layout image      | Not in repository; exact page/grid proportions unknown                                 | Phase 3 template seeding |
| Auth / access control       | Deferred to Phase 6; app is trusted-LAN only                                           | Before remote exposure   |
| Job runner                  | No worker yet; `export_jobs`/`ai_analyses` statuses are the boundary                   | Phase 4–5                |
| Exact template dimensions   | Only explicit mm is decided; per-family values open                                    | Phase 3                  |
| S3/RustFS integration tests | S3 provider implemented, not tested against live RustFS                                | Phase 2/6                |
| Visual regression           | Not set up                                                                             | Phase 6                  |
| Astryx beta upgrade policy  | Pinned 0.7.17; deliberate upgrade + visual review                                      | Ongoing                  |
| Minimum effective DPI       | Policy not implemented                                                                 | Phase 5                  |
| Colour management           | Not decided                                                                            | Phase 5                  |
| Streaming uploads           | Storage `put` takes a full `Uint8Array`                                                | Phase 2                  |
| Content delivery            | No local proxy or download endpoint                                                    | Phase 2                  |
| JSONB validation            | No runtime schema for layout documents                                                 | Phase 3                  |
| Frame containment           | DB-enforced by `ck_photo_frames_bounds`; JSONB templates still lack runtime validation | Phase 3                  |
| Docker execution            | `docker compose config` validates; stack not run in this environment                   | Deployment verification  |

## 10. What Phase 2 should build next

1. **Ingestion first.** Add streaming uploads (local proxy + S3 presigned PUT),
   checksum, duplicate reporting and import-from-root with `O_NOFOLLOW`.
2. **Content delivery.** Authenticated local proxy and presigned S3 downloads,
   with correct MIME, cache headers and range support if previews need it.
3. **Metadata and thumbnails.** EXIF extraction into `photo_metadata` (nullable
   `captured_at`, never fabricated) and `sharp`-generated previews stored under
   server-generated keys.
4. **Library UI.** Root browser backed by the existing sandboxed entries API,
   responsive grid, upload progress, selection, sorting/filtering and duplicate
   review.
5. **Selection.** Persist ordered project selections in `album_project_assets`
   ready for the Phase 3 designer.
6. **Tests and proof.** RustFS integration test, HEIC/AVIF corpus, large-file
   memory test, traversal/regression suite, and a byte-identical original check.

Do not start the canvas editor before ingestion and content delivery are stable;
the designer depends on real assets, dimensions and thumbnails.
