# AlbumForge Studio — UI Inventory (Phase 1 shell → Phase 3 designer)

> Audit date: 2026-12-02. Companion to `docs/capability-report.md`.
>
> **Phase 3 update:** `/library` is a working photo library; `/albums` is a real project list and `/albums/[id]` is a three-pane designer with an SVG millimetre canvas, frame drag/resize, autosave and proof. `/templates` remains informational. Sections 1–6 describe the Phase 1 shell; 7–8 the library/appearance work; 9 the language switch; 10 the album designer. No batch AI review or export UI exists yet.

---

## 1. Navigation and shell

| Aspect             | Detail                                                                                                                                                                                                                             | Evidence                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| App shell          | Astryx `AppShell` with `sideNav`, `height="fill"`, `contentPadding={0}`, `variant="surface"`                                                                                                                                       | `src/app/(studio)/layout.tsx:8-15`                                                |
| Side nav           | Astryx `SideNav`, `aria-label="Studio navigation"`, `collapsible={{ hasButton: true }}` (user-collapsible via a built-in button)                                                                                                   | `src/components/sidebar-nav.tsx:48-56`                                            |
| Collapse / mobile  | Collapse button from the `collapsible` prop; responsive mobile behavior (drawer) is inherited from Astryx `AppShell`/`SideNav` internals (`isMobile`/drawer logic in `@astryxdesign/core` 0.7.17), not app code                    | `sidebar-nav.tsx:50`; `node_modules/@astryxdesign/core/dist/AppShell/AppShell.js` |
| Header             | `SideNavHeading` "AlbumForge" / superheading "Studio" with `StudioIcon name="images"` (serializable client icon), heading links to `/`                                                                                             | `sidebar-nav.tsx:52-57`; `src/components/studio-icon.tsx`                         |
| Nav groups & items | **Workspace**: Dashboard `/`, Photo Library `/library`, My Albums `/albums` · **Studio**: Templates `/templates` · **System**: Settings `/settings`. Active state: exact match for `/`, prefix match (`href` or `href/`) otherwise | `sidebar-nav.tsx:20-36, 68-100`                                                   |
| Footer             | Live status badge — "Operational" (success) / "Degraded" or "Readiness unavailable" (warning) / "API offline" (error) / "Checking" (neutral), driven by `useSystemStatus()` (info + readiness) — plus "v0.1.0 · Phase 2"           | `sidebar-nav.tsx:40-50, 64-71`; `src/lib/app-meta.ts`                             |
| Theme              | Astryx **chocolate** theme, forced `mode="dark"`; generated registration file imports `@astryxdesign/theme-chocolate/built` + theme/fonts CSS; single theme, slug `chocolate`                                                      | `src/app/providers.tsx:16`; `src/astryx-themes.ts`                                |
| Fonts              | Self-hosted woff2 via the theme: **Albert Sans** (text), **Fraunces** (display), **JetBrains Mono** (code), `font-display: fallback`                                                                                               | `node_modules/@astryxdesign/theme-chocolate/fonts.css`                            |
| Global setup       | `reset.css` + `astryx.css` imported in root layout (required for styled components); metadata title template `%s · AlbumForge Studio`; viewport `colorScheme: 'dark'`, `themeColor: '#141010'`                                     | `src/app/layout.tsx:4-5, 11-28`                                                   |
| Providers          | `Theme` → `LinkProvider` (Next `Link`) → `QueryClientProvider` (TanStack Query)                                                                                                                                                    | `src/app/providers.tsx:12-21`                                                     |
| Skip link          | Provided by Astryx `AppShell` (WCAG 2.4.1 focusable skip-link target that moves focus to main content) — inherited, not app code                                                                                                   | `@astryxdesign/core/dist/AppShell/AppShell.js`                                    |
| Page frame         | Every page body: `PageFrame` = `Layout` with `contentWidth={1320}`, `padding={6}`, and a `LayoutContent` wrapper (provides the actual inset), then a single `VStack gap={6}` column                                                | `src/components/page-frame.tsx`                                                   |
| Page header        | Shared `PageHeader`: eyebrow label (accent), phase badge (warning), `Heading level 1`, large secondary description, action row                                                                                                     | `src/components/page-header.tsx`                                                  |
| Placeholder block  | Shared `PhasePlaceholder`: muted `EmptyState` card with icon + "Back to dashboard" button, optional child card, and a "Planned capabilities" checklist                                                                             | `src/components/phase-placeholder.tsx`                                            |
| Icons              | `StudioIcon` client registry wrapping lucide-react (18 icons) so Server Components pass a serializable name                                                                                                                        | `src/components/studio-icon.tsx`                                                  |

---

## 2. Page-by-page inventory

| Route             | Title (document)              | Purpose                                                             | Rendering                                                                                                           | Main components                                                                                                                                                                                                                                                                                                                                        | Interactions                                                                                                                                                                       |
| ----------------- | ----------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`               | Dashboard · AlbumForge Studio | Phase 1 dashboard: what exists, what's next, live foundation status | **Static server component** (no dynamic APIs); interactivity via client islands (`SystemStatusPanel`, `SidebarNav`) | `PageFrame`, `PageHeader` (type `display-2`, actions), `Card`, `Grid`, `List`, `Badge`, `StudioIcon`, `SystemStatusPanel`                                                                                                                                                                                                                              | Hero buttons: "Open photo library" → `/library` (primary), "Review system settings" → `/settings`; live status cards refresh (see §3); degraded-state banner appears automatically |
| `/library`        | Photo Library                 | Working upload/import library with thumbnails and selection         | **Dynamic SSR shell** + client workspace: server reads roots/limits, client queries assets                          | `PageHeader`, `LibraryWorkspace` (FileInput, upload banner, search/sort, select-all, asset grid), `PhotoCard`, `RootImportDialog`, `Lightbox`                                                                                                                                                                                                          | Upload files (sequential, duplicate-aware), import from a sandboxed root, search, sort asc/desc, select one/all/clear, open lightbox, load more; empty/loading/error states        |
| `/albums`         | My Albums                     | Phase 3 placeholder + explains the project data model               | **Static server component**                                                                                         | `PageHeader` (phase "Phase 3"), "Project model" card (6 entities, check list), "Physical first" card (mm/normalized-geometry explainer), `PhasePlaceholder` (7 planned capabilities) + "Template-ready" card                                                                                                                                           | "Back to dashboard" only; no album creation, list, or editor                                                                                                                       |
| `/templates`      | Templates                     | Phase 3 placeholder + planned template families                     | **Static server component**                                                                                         | `PageHeader` (phase "Phase 3"), "Initial template library" card listing 8 families each badged "Planned", `PhasePlaceholder` (7 planned capabilities) + "Print sizes are data, not conventions" card                                                                                                                                                   | "Back to dashboard" only; no template documents exist                                                                                                                              |
| `/settings`       | Settings                      | Runtime facts, feature gates, photo roots, API surface              | **Dynamic SSR** — `force-dynamic` + `await getSystemInfo()`                                                         | `PageHeader`, info `Banner` ("Configuration is environment-driven"), 4 cards: Runtime (app version, environment badge, API version, storage backend, AI gateway), Feature gates (Photo Library / Album Designer / AI Assistant / Print Export — all currently "Planned · Phase N" because `info.features.*` are all `false`), Photo roots, API surface | "Open" external links to 5 endpoints: `/api/v1/health/live`, `/health/ready`, `/health/version`, `/system/info`, `/filesystem/roots`                                               |
| any unknown route | 404                           | "Page not found"                                                    | Static `not-found.tsx` (own `AppShell` + `SidebarNav` island since it is outside the `(studio)` group)              | `EmptyState`, primary "Back to dashboard" button                                                                                                                                                                                                                                                                                                       | Single action back to `/`                                                                                                                                                          |

**Dashboard composition detail** (`src/app/(studio)/page.tsx`):

- **Hero** (muted card): eyebrow "AlbumForge Studio · Phase 1", phase badge "Foundation live", title, description of foundation scope, two action buttons.
- **Badge row**: "Self-hosted", "PostgreSQL", "Local + S3 storage", "LiteLLM-ready" (aspirational label — see §5).
- **Foundation status**: heading + "Readiness refreshes every 30 seconds" caption, "Phase 1 running" badge, then `SystemStatusPanel`.
- **`SystemStatusPanel`** (client, `src/features/system/system-status-panel.tsx`): three states —
  - _loading_: 4 skeleton cards (`Skeleton`);
  - _offline_ (both info and readiness failed): error `Banner` "API unreachable" with a **Retry** button calling `info.refetch()` + `readiness.refetch()`;
  - _normal_: 4 status cards — **API** (Online, `v0.1.0 · <environment>`), **Database** ("Ready/Unavailable/Checking" + latency "PostgreSQL responded in N ms"), **Storage** (Ready/Unavailable + backend kind), **Photo roots** ("None configured" or "N of M ready" + root labels). Below: warning banner when readiness is `degraded`, and badges for AI-gateway configured/not and storage backend.
- **Workflow cards**: 4 numbered steps — 01 Import (Phase 2, "Next" warning badge), 02 Compose (Phase 3–4, "Planned"), 03 Arrange (Phase 3, "Planned"), 04 Print (Phase 5, "Planned"), responsive grid (`minWidth: 240, max: 4`).
- **Delivered / Next-up panels**: "Delivered in this foundation" checklist (8 items) and "Photo Library" next-milestone card (5 items) with a secondary button to `/library`.
- **Footer line**: deployment stack text ("Docker Compose · PostgreSQL · Local or S3-compatible object storage · LiteLLM gateway").

---

## 3. Interaction / state model

### Client data layer

| Item                 | Value                                                                                                                                                                                                                                                                                                     | Evidence                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Server state         | TanStack Query v5 (`@tanstack/react-query ^5.108.4`)                                                                                                                                                                                                                                                      | `package.json`; `src/features/system/hooks.ts`                |
| Query: system info   | key `['system','info']`, `staleTime: 60_000` (60 s), default window-focus refetch, default retry policy                                                                                                                                                                                                   | `src/features/system/hooks.ts:5-11`                           |
| Query: readiness     | key `['system','readiness']`, `refetchInterval: 30_000` (polls every 30 s), `retry: false` (a failed probe shows immediately rather than retrying)                                                                                                                                                        | `hooks.ts:13-20`                                              |
| Derived hook         | `useSystemStatus()` returns `isChecking`, `isOffline` (both queries errored), `isReady` (`status === 'ready'`)                                                                                                                                                                                            | `hooks.ts:22-33`                                              |
| QueryClient defaults | `staleTime: 30_000`, `refetchOnWindowFocus: true`, retry: **no retry for 4xx** (`status 1–499`), at most **1 retry** for network/5xx; mutations `retry: 0`                                                                                                                                                | `src/lib/query/client.ts:7-19`                                |
| Request client       | `apiGet<T>`: GET only, `Accept: application/json`, `cache: 'no-store'`, **15 s timeout** (`AbortSignal.timeout(15_000)` combined with caller signal via `AbortSignal.any`)                                                                                                                                | `src/lib/api/client.ts:27, 42-63`                             |
| Error handling       | Non-JSON → treated as no body; non-OK (unless status whitelisted via `allowStatus`) throws `ApiError { status, code, details, requestId }` parsed from the envelope `{ error: { code, message, details, request_id } }`; network failure → `status: 0, code: 'network_error'`; timeout → friendly message | `client.ts:34-81`; envelope type `src/lib/api-types.ts:82-91` |
| 503 tolerance        | Readiness query passes `allowStatus: [503]` so a degraded (503) response is data, not an error                                                                                                                                                                                                            | `src/features/system/api.ts:8-13`                             |

### Server API behavior backing the UI

| Aspect            | Value                                                                                                                                                            | Evidence                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Envelope          | Success = JSON body; failure = `{ error: { code, message, details, request_id } }` with sanitized messages; Zod issues → 422 `validation_error` with field paths | `src/lib/http/api-route.ts:61-130`; `tests/api.test.ts:33-43` |
| Tracing / headers | `X-Request-ID` echoed or generated on every response (incl. errors); `Cache-Control: no-store`; access log line with method/path/status/duration                 | `api-route.ts:24-57`                                          |

### State coverage summary

Covered: initial skeleton, offline banner + manual retry, degraded warning, stale-while-revalidate via staleTime, 4xx no-retry. **Not covered (no screens yet):** optimistic updates, mutations, infinite scroll/pagination state, selection state, undo history, unsaved-changes guards — these arrive with the Phase 2 library and Phase 3 editor.

---

## 4. Visual / UX assessment

**Strengths**

- **Information hierarchy** is consistent and honest: every page opens with the same `PageHeader` grammar (eyebrow → phase badge → H1 → large description → actions), sections use `Heading level 2`, cards use `level 3`. Phase labels ("Phase 2/3/5", "Planned", "Next") make scope explicit everywhere rather than hiding unbuilt features.
- **Status is never color-only.** Every status is a `Badge` with a text label ("API offline", "3 of 3 available", "Ready", "Planned · Phase 4"); icons accompany rather than replace text. Tone colors (success/error/warning/neutral) are redundant encoding.
- **Accessibility**: semantic heading levels (`PageHeader` H1, `headingLevel` props on `EmptyState`), skip link inherited from Astryx `AppShell` (WCAG 2.4.1 focus management on route change), `aria-label` on the nav, decorative SVG marked `aria-hidden`, focusable skip-link target, buttons carry `label` props, dark color scheme declared. Document titles via the metadata template.
- **Responsive expectations**: Astryx `Grid` uses `minWidth/max` column collapsing; `HStack wrap="wrap"` on badge/action rows; `textWrap="balance"/"pretty"`; AppShell provides the mobile drawer. The layout should degrade cleanly to tablet/mobile, though this is framework behavior rather than tested app behavior (no E2E tests).
- **Live feedback**: the dashboard is the only page with real state, and it handles its three states (loading skeletons / offline banner with retry / live cards with latency numbers) properly, plus a degraded banner distinguishing partial failure.
- **Visual identity**: coherent chocolate dark theme with self-hosted fonts (Fraunces display, Albert Sans text, JetBrains Mono for code/endpoint strings), consistent icon language via one `StudioIcon` registry.

**What is missing visually for a professional editor** (expected — none of this exists yet):

- **No images anywhere.** The UI never renders a single photograph or thumbnail; there is no `<img>`/image component in app code, because no content/thumbnail endpoint exists.
- **No workspace surfaces**: no canvas, no inspector/properties panel, no layers list, no page navigator, no crop/rotate UI, no rulers or bleed/safe guides, no timeline/history, no toolbar, no context menus, no drag handles.
- **Phase 2 added the photo grid, selection, search/sort and upload/import flows**; batch upload progress, richer duplicate review, template previews and the canvas editor are still missing.
- **No editable content states**: empty states exist only as phase placeholders; there are no "no photos in this folder" or "album is empty" working empty states, no error toasts, no modals, no dialogs.

---

### 4.1 Visual reference

Manually captured from the running production build on 2026-12-01 (Playwright, 1440×1600 desktop and 390×1500 mobile, chocolate dark theme). No console errors were reported on any page.

**Dashboard** — live foundation status, production workflow, Phase 1 deliverables and next milestone.

![Dashboard](images/dashboard.png)

**Photo Library** — working upload/import library with thumbnails, search, sort and multi-select.

![Photo Library](images/library.png)

**Settings** — runtime facts, AI gateway, feature gates, photo roots, API surface.

![Settings](images/settings.png)

**Mobile (390 px)** — AppShell switches to the mobile drawer; hero actions wrap.

![Dashboard on mobile](images/dashboard-mobile.png)

**404** — unknown routes render inside the studio shell.

![404](images/404.png)

---

## 5. Known UI issues and risks

| #   | Issue / risk                                                                                                                                                                                                                                                                                  | Severity                                    | Evidence                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | **Placeholder pages are intentionally non-functional** — `/library`, `/albums`, `/templates` contain no working feature; users cannot import, create albums, or pick templates. Action buttons exist only on `/` and in placeholders ("Back to dashboard").                                   | Expected (Phase 1), but blocks any real use | `library/page.tsx:88-101`, `albums/page.tsx:78-105`, `templates/page.tsx:64-92` |
| 2   | **Deployment and AI are wired but not production-verified.** Dockerfile/Compose/CI exist and `docker compose config` passes; no Docker daemon was available to build/run. AI is a real opt-in analysis path (AI SDK + Mastra, mock-gateway verified) but no gateway is configured by default. | Low; verification gap                       | `Dockerfile`, `docker-compose.yml`; `src/lib/ai/**`, `src/mastra/**`            |
| 3   | **No auth**: any visitor who can reach the server sees all pages and can call all APIs (including filesystem browsing). Fine for trusted LAN single-user; unsafe beyond that.                                                                                                                 | High (for exposure), out of Phase 1 scope   | No middleware/session code in `src/`                                            |
| 4   | **No album creation or canvas** — upload/import now exist, but the album workflow itself does not.                                                                                                                                                                                            | Expected (Phase 3)                          | `albums/page.tsx`, `templates/page.tsx`                                         |
| 7   | **`/library` links nowhere actionable**: it names `/api/v1/filesystem/entries` as inline code rather than a clickable link (unlike `/settings`, which links endpoints), and raw JSON is not a user-facing browsing experience.                                                                | Low                                         | `library/page.tsx:78-84` vs `settings/page.tsx:180-186`                         |
| 8   | **No real data anywhere**: root lists come from env (`FILESYSTEM_ROOTS` defaults to `[]`), so out of the box users see "No roots configured" banners on `/library` and "None configured" on the dashboard.                                                                                    | Expected; needs deployment config + docs    | `env.ts:63`; `library/page.tsx:50-55`                                           |
| 9   | **No E2E/visual regression**: `.github/workflows/ci.yml` runs lint, typecheck, unit tests, build, and migrations, but there are no Playwright tests; responsive drawer, skip link and focus behavior are inherited from Astryx and only manually spot-checked.                                | Low (Phase 1)                               | `.github/workflows/ci.yml`; no Playwright test files                            |
| 10  | **No undo/unsaved-data guards** — irrelevant today (nothing editable), but the interaction model must add them with the Phase 3 editor.                                                                                                                                                       | Deferred                                    | —                                                                               |

---

## 6. Recommended next UI milestone (Phase 2, concrete)

Goal: turn `/library` from a description into a working browse-and-select screen **without** waiting for heavy processing. Order by dependency:

1. **Content + thumbnail prerequisite (backend, unblocks everything visual)**
   - `GET /api/v1/filesystem/content?root&path` — read-only file streaming with `O_NOFOLLOW` (closes the TOCTOU window already documented in `src/lib/fs/browser.ts:25-28`).
   - `GET /api/v1/filesystem/thumbnail` (or derivative keys via the storage abstraction) using the installed-but-unused `sharp`; cap dimensions, cache by mtime.
2. **Library browse screen** (replace the placeholder at `src/app/(studio)/library/page.tsx`)
   - Root picker (data already available from `useSystemInfo` or a new `['filesystem','roots']` query).
   - Breadcrumb + folder navigation over `['filesystem','entries', root, path]` TanStack query; reuse the API's `sort/order/offset/limit/hasMore`.
   - Responsive thumbnail grid (Astryx `Grid`) with per-entry metadata badges (extension, size, mtime, `isSymlink`) and an `imagesOnly` toggle; skeleton + "empty folder" states; pagination or infinite scroll driven by `hasMore`.
   - Detail side panel: filename, path, size, modified time, format; "Import" affordance (disabled until the import API lands).
3. **Upload flow (same phase)**
   - Upload button → route writing through `StorageProvider.put` (already atomic); progress list with per-file state; SHA-256 duplicate warning surfaced rather than silently dropped (schema already indexed for it, `src/lib/db/schema.ts:227`).
4. **Shared infrastructure**
   - New TanStack Query keys (`filesystem/entries`, `filesystem/roots`) following the existing `['system', …]` conventions and the `apiGet` timeout/error-envelope client.
   - A reusable `EntryGrid`/`EntryBadge` component set in `src/components/`, matching the current `StudioIcon`/`PageFrame` patterns.
5. **Copy fixes riding along**
   - Build and smoke-test the Docker image on a Docker host; keep `docs/capability-report.md` current as deployment and AI work land.

Everything above reuses shipped capabilities: the entries API (sort/filter/pagination), the storage abstraction (thumbnails → derivatives, uploads → `put`), the error envelope/timeout client, and the badge/skeleton/banner patterns already proven on the dashboard.

---

## 7. Phase 2 delta — working Photo Library

**Status:** `/library` is now functional. Uploads and imports write immutable originals to storage, generate 480 px WebP thumbnails and 1600 px previews with `sharp`, extract EXIF with `exifr`, detect exact duplicates by SHA-256, and persist assets in PostgreSQL. `/settings` shows the AI gateway and Mastra agent status.

### Routes and components

| Area                | Implementation                                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/library`          | Server shell reads roots and `MAX_UPLOAD_MB`, then renders the client `LibraryWorkspace` (`src/features/library/library-workspace.tsx`)                                       |
| Upload              | Astryx `FileInput` (multi-file, accept list, max size), sequential upload with per-file error collection; exact duplicate returns the existing asset and shows an info banner |
| Root import         | `RootImportDialog`: root selector, breadcrumb path, directory listing, per-image Import; uses `/api/v1/filesystem/entries` + `/api/v1/assets/import`                          |
| Grid                | Responsive `Grid` (180 px minimum, up to 6 columns), 4:3 `AspectRatio` thumbnails, filename, capture/import date, dimensions, format, size                                    |
| Selection           | Per-card checkbox, select-all/indeterminate checkbox, selected count, clear selection                                                                                         |
| Filtering           | Filename search (deferred), sort by import date / capture date / filename / file size, asc/desc toggle, load more                                                             |
| Viewing             | Astryx `Lightbox` with zoom, gallery next/previous, original content URL                                                                                                      |
| Upload feedback     | Success/warning/info/error `Banner`; duplicate counts; invalid format/size errors                                                                                             |
| Empty/loading/error | Skeleton grid, empty-library and no-search-results `EmptyState`, API error `Banner` with retry                                                                                |

### Client state and data

| Item             | Value                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------ |
| Asset list query | `['assets', { q, sort, order, limit }]`, stale 10 s, `keepPreviousData`                    |
| Upload           | `POST /api/v1/assets/upload` multipart, then invalidate `['assets']`                       |
| Root import      | `POST /api/v1/assets/import` JSON `{root, path}`, then invalidate `['assets']`             |
| Root entries     | `['filesystem','entries', rootId, path]` in the import dialog                              |
| Selection        | Local `Set<assetId>` scoped to the loaded list; batch album actions intentionally deferred |

### Visual reference (Phase 2)

**Library** — real uploaded/imported assets, thumbnails, selection, filters.

![Photo Library](images/library.png)

**Root import dialog** — read-only mounted directory with per-image import.

![Import from photo roots](images/import-dialog.png)

**Library on mobile (390 px)** — stacked toolbar, single-column grid.

![Photo Library on mobile](images/library-mobile.png)

**Settings** — AI gateway (provider, models, structured outputs, Mastra agent) and upload limit. The values shown come from a local mock OpenAI-compatible gateway used for verification, not a production VLM.

![Settings](images/settings.png)

### Phase 2 UI notes and remaining gaps

- The grid uses 4:3 cover thumbnails; portrait/square images are cropped for the tile, not edited.
- No capture-date/GPS/camera filter controls yet (API supports these query parameters).
- No delete/restore, collections, or "add to album" actions yet.
- No batch AI action button; analysis is currently invoked via `POST /api/v1/assets/<id>/analyze`.
- Uploads are sequential and buffered (≤ `MAX_UPLOAD_MB`); no resumable/presigned browser transfer.
- At the Phase 2 audit, `albums` and `templates` were informational placeholders.
  Phase 3 replaced `/albums` with a real list and designer (section 10);
  `/templates` is still informational.
- No automated Playwright suite; the screenshots above were captured manually after checking console errors.

---

## 8. Appearance and layout update (2026-12-02)

- **Light / dark / system** is implemented through Astryx tokens and a cookie
  (SSR-safe, no flash), with a toggle in the context bar and
  **Settings → Appearance**.
- A slim **context bar** now provides breadcrumb, Appearance badge, Settings and
  theme toggle on every page. It keeps global actions out of the page hero.
- The dashboard was updated from Phase 1 copy to current Phase 2 capabilities and
  a Phase 3 "Album Designer" next milestone.
- Design direction is documented in
  [ui-design.md](./research/ui-design.md), with references from Lightroom,
  Darkroom, IMG.LY Photo Book, Carbon/Material and NN/g dark-mode guidance.
- Editor layout for Phase 3 is specified as left rail (Assets/Pages/Templates),
  neutral canvas, right inspector, bottom filmstrip, and a single command bar.

**Light mode** — warm paper surfaces; the photo remains the only saturated object.

![Photo Library in light mode](images/library-light.png)

**Dark mode** — neutral near-black surfaces for editing.

![Photo Library in dark mode](images/library.png)

**Settings appearance** — System/Light/Dark control.

![Settings appearance](images/settings-light.png)

---

## 9. Interface language (2026-12-02)

- **English / 简体中文** switch in the context bar and
  **Settings → Language**.
- Locale resolution order: `albumforge-locale` cookie → `Accept-Language`
  (`zh` → `zh-CN`) → English. The cookie is SSR-read, so server-rendered pages
  and client components agree on the first paint.
- `<html lang>` follows the active locale; date formatting uses the locale
  through `Intl.DateTimeFormat`.
- Astryx built-in strings (file picker, selectors, pagination, …) are localized
  with `InternationalizationProvider` and the shipped `zh-CN` catalog. App copy
  lives in `src/lib/i18n/messages/en.ts` and `zh-CN.ts`, keyed by a typed
  `MessageKey`; missing keys fall back to English.
- Server pages use `getServerI18n()`; client components use `useI18n()`. Both
  share the same `translate()` implementation.
- Not localized yet: API error messages, photo metadata values (camera/lens),
  and user-supplied names.

**Simplified Chinese, light mode** — dashboard, library, settings, albums and
templates.

![Dashboard in Simplified Chinese](images/dashboard-zh.png)

![Photo Library in Simplified Chinese](images/library-zh.png)

![Settings in Simplified Chinese](images/settings-zh.png)

---

## 10. Album designer (2026-12-02)

The `/albums` page is now a real project list, and `/albums/[id]` is a working
three-pane designer.

### Albums list

- Search over loaded projects; total count; load more.
- Cards show name, status, page count, millimetre and inch page size, DPI and
  localized updated date.
- Create dialog: name, page preset (A4 portrait/landscape, 12/10/8-inch), a
  built-in template or blank page, optional description.
- Empty, loading, error and no-search-result states.

![Albums list](images/albums.png)

![Create album](images/create-album.png)

### Designer shell

`Layout` supplies header, start rail, content canvas, end inspector and footer
filmstrip. The canvas is a neutral `Theme` scope so photo colour is judged
against grey, not the warm app surface.

| Region    | Behavior                                                                            |
| --------- | ----------------------------------------------------------------------------------- |
| Header    | Back, album name, page count, save state, undo/redo, proof                          |
| Left rail | Assets / Pages / Templates segmented control                                        |
| Canvas    | SVG page at true aspect ratio, bleed shading, safe-area dashed guide                |
| Frames    | Click/Enter selects, drag moves, bottom-right handle resizes, lock disables editing |
| Inspector | Millimetre X/Y/width/height, lock, placed photo, proof                              |
| Filmstrip | Page thumbnails, add page, selection                                                |
| Autosave  | Debounced PATCH; save state badge; revision conflict notice                         |

![Designer, A4 nine-grid](images/designer-a4.png)

**Simplified Chinese** — the designer uses the same layout with localized
labels and template names.

![Designer in Simplified Chinese](images/designer-zh.png)

**Dark mode** — the chrome follows the app theme; the page stays a light print
surface.

![Designer in dark mode](images/designer-dark.png)

![Designer with templates rail](images/designer-templates.png)

![Empty page after adding a page](images/designer-addpage.png)

### Proof dialog

Renders the default recipe from the original at 1600 px, shows the image, pixel
size, render time, CIEDE2000 mean/p95/max and aspect delta. The current test
asset measures mean 0.57, p95 1.47, max 11.46; the max outlier is documented as
a v1 lossy-proxy limitation, not a compliance claim.

![Print proof](images/designer-proof.png)

### Implementation notes

- `src/features/albums/designer/page-canvas.tsx` uses SVG for geometry and a
  transparent HTML `<button>` overlay inside `foreignObject` for keyboard focus
  and pointer capture. No raw `<div>` wraps the canvas.
- Drag/resize is committed once on pointer-up, so autosave and undo see one
  operation per gesture.
- Frame IDs are regenerated by the server on page PATCH; the designer preserves
  selection by frame index after each save.
- The editor is desktop-first; the mobile layout is not tuned for canvas work.

### Known UI gaps

- No snapping/alignment guides, distribution, z-order controls or overlap
  warnings.
- Applying a template reassigns placed photos to the new frames by order;
  surplus placements are dropped when the new layout has fewer frames.
- No text editor or aspect-ratio crop presets yet.
- Undo/redo covers frame geometry/lock/asset/recipe changes, not page operations.

---

## 11. Photo editor (2026-12-02)

The selected frame exposes **Edit photo**. The dialog shows a WebGL2 preview of
the 2560 px proxy and writes a per-frame `EditRecipeV1`:

- rotation 0/90/180/270 and horizontal/vertical flips;
- fit-to-frame crop plus normalized crop sliders;
- look preset (natural/warm/cool/film/vivid/mono) and exposure, contrast,
  saturation, temperature, tint and sharpen;
- reset, proof with the current recipe, and save.

Geometry is drawn with Canvas2D; the look is a WebGL2 shader. If WebGL2 is
unavailable, the preview falls back to Canvas2D plus an approximate CSS filter.
The page canvas renders saved crop/rotation/flip exactly and approximates the
look with CSS filters; the server proof is authoritative.

Recipe persistence uses `photo_frames.recipe` (nullable JSONB, migration
`0003_frame_recipe`). Applying a new template keeps placed photos but clears
the stale recipe because the opening changed.

![Photo editor](images/designer-editor.png)

![Proof from the editor](images/designer-editor-proof.png)

The saved recipe is reflected on the page canvas immediately; crop, rotation and
flips are geometric, while the look is a CSS approximation until proof.

![Page canvas after saving the recipe](images/designer-editor-saved.png)

---

## 12. Smart Enhance (2026-12-02)

Smart Enhance v1 adds a reviewable AI suggestion layer:

- Analysis v2 returns scene, face count, confidence, recommended look and a
  validated crop recommendation.
- **Photo editor → Suggest look** shows the scene, faces, confidence and reason;
  applying it updates the live preview. Suggested crop is applied only when the
  current recipe has no rotation or flips.
- **Designer → Smart Enhance** analyzes every photo on the page with bounded
  concurrency, lists scene/look/crop badges, and lets the user deselect frames
  before applying. The apply step is one undoable page-level change.
- Every suggestion remains advisory; declining or closing leaves the frame
  untouched.

![Smart Enhance batch review](images/designer-smart-enhance.png)

![Smart Enhance in the photo editor](images/designer-smart-enhance-editor.png)

![Page canvas after applying Smart Enhance](images/designer-smart-enhance-applied.png)

---

## 13. Print export (2026-12-02)

The designer toolbar exposes **Export**:

- preflight summary with page/error/warning counts;
- per-page issue badges for safe margin, effective DPI, empty frames, overlap,
  missing photographs and unrendered text;
- 150/300 DPI selector;
- **Download current page** JPEG and **Download PDF**;
- blocking errors disable PDF export.

![Export album](images/designer-export.png)

The server renders from original photographs through the frame recipes, then
assembles the PDF with `pdf-lib`. Page boxes include the configured bleed; text
elements are rasterized as a print overlay, and the current background is white.

---

## 14. Video moments (2026-12-03)

The sidebar now includes **Videos**. The page uploads video files, shows poster,
duration, resolution, audio flag and analysis status, and exposes analysis and
extraction.

- **Analyze** starts a manual in-process job; the card shows stage/progress and a
  cancel action. Polling stops when the job reaches a terminal state.
- **Extract moments** opens a large review dialog:
  - range-capable video player with poster;
  - candidate thumbnails with timestamp, score and reasons (sharp, exposure,
    colour, audio peak, motion, AI pick);
  - multi-select, auto-pick, 2/4/6/9, hero+strip and contact-sheet layout choices;
  - album selector and **Create story page**, or **Add frames to library**;
  - nothing is applied until the user confirms.
- Accepted frames keep the original video resolution and become normal photo
  assets, so the designer, recipes, proof and print path all reuse them.
- Stage copy: queued → finding shots → audio peaks → motion → candidates → AI →
  ready. The dialog shows `Analyzing N%`, a progress bar and a cancel button.

![Video moments](images/videos.png)

![Extract moments](images/videos-extract.png)

![Story page created](images/videos-extract-created.png)

### Batch queue and contact sheet

- Photo-root batch card opens a folder dialog; new videos are imported and
  queued. Duplicates are reused.
- A selection bar above the grid queues selected library videos.
- The batch panel shows processed/total progress, current video, pause/resume/
  cancel, per-item status/progress and retry-failed. Recent batches are listed
  below.
- Contact-sheet pages write `mm:ss` captions under each photo; captions use the
  bundled Ma Shan Zheng handwriting face and render in the designer and print
  renderer. The sheet title uses Smiley Sans / 得意黑.

![Batch queue](images/videos-batch.png)

![Folder batch](images/videos-batch-folder.png)

![Contact sheet](images/videos-contact.png)

### Known gaps

- AI ranking is optional, advisory and off by default; the image VLM adapter is
  used until a native video model exists.
- Batch metadata is in-process; per-video status is durable and a restart can be
  followed by a new batch.
- Contact-sheet photos are cover-cropped to the page grid; `contain`/custom fit
  is not available yet.
- QR video links remain v2.

---

## 15. Text editing and print export jobs (2026-12-03)

### Text

With no frame selected, the page inspector shows a **Text** section: add text,
edit content, choose Ma Shan Zheng / Smiley Sans / LXGW WenKai / sans / serif,
set size in mm and alignment, or delete. Edits go through the normal autosave,
revision check and undo/redo history. New text lands at a fixed default rect;
canvas-side selection/move is not implemented yet.

![Text editing](images/designer-text.png)

### Export

The export dialog adds **Crop marks** and **Extend artwork into bleed** toggles
(default on), keeps the synchronous PDF/JPEG actions, and adds background export:

- start a durable `export_jobs` PDF job;
- live status/progress with cancel;
- retry for failed/cancelled jobs;
- download retained PDF artifacts;
- recent job list; closing the dialog does not cancel a job.

![Export dialog](images/export-dialog.png)

![Background export jobs](images/export-jobs.png)

### Status

- Crop marks, bleed extension, MediaBox/BleedBox/TrimBox and sRGB OutputIntent
  are implemented.
- PDF/X/CMYK profiles and preflight are not implemented.
- Text is rasterized into the page JPEG; vector text is pending.
