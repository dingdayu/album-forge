# Phase 3 — Album Designer and Smart Enhance: implementation plan

Status: **increments A–F implemented (2026-12-02)**. This document fixes the
contracts that parallel work shared. It is intentionally narrower than the full
roadmap: Phase 3 is delivered in increments, each ending in a runnable workflow.
See [phase-3-report.md](./phase-3-report.md) for the delivered state and the
remaining gaps.

## 1. Increment A — deterministic edit pipeline

### 1.1 Edit proxy

- One sRGB proxy per asset, longest edge **2560 px**, key
  `derivatives/{assetId}/proxy-2560.webp`.
- Generated lazily on first request and cached in object storage.
- The proxy is for **composition and preview only**. Print and sharpness proof
  always render from the original.
- Endpoint: `GET /api/v1/assets/{id}/proxy` → `image/webp`, private cache.

### 1.2 Shared recipe

A recipe is a small JSON document, versioned independently of the asset:

```json
{
  "schemaVersion": 1,
  "crop": { "x": 0.1, "y": 0.05, "width": 0.8, "height": 0.9 },
  "rotation": 0,
  "flipHorizontal": false,
  "flipVertical": false,
  "look": {
    "preset": "natural",
    "exposure": 0,
    "contrast": 0,
    "saturation": 0,
    "temperature": 0,
    "tint": 0,
    "sharpen": 0
  }
}
```

- Crop is normalized against the transformed image (after EXIF orientation,
  recipe rotation, and flips).
- Presets (`natural`, `warm`, `cool`, `film`, `vivid`, `mono`) are deterministic
  parameter offsets, not opaque LUTs. Explicit values add to preset offsets and
  are clamped.
- The browser preview and the server proof consume **the same recipe**. The
  server remains authoritative for pixels.
- Originals are never modified.

### 1.3 Server proof

- `POST /api/v1/assets/{id}/proof` with `{ recipe, maxDimension? }` returns a
  JPEG rendered from the original.
- `POST /api/v1/assets/{id}/proof/report` returns geometry and CIEDE2000
  statistics comparing the proxy path with the original path at a small sample
  size.
- Tolerance targets from ADR-16: ΔE00 p95 ≤ 2.0, max ≤ 4.0 for preview vs
  proof; geometry ≤ 0.25 px.
- v1 uses sharp colour operators (modulate/linear/recomb/sharpen), which are
  approximations. If proof/report cannot meet the target for a recipe, the UI
  must surface the measured values rather than claim compliance.

## 2. Increment B — runtime capabilities

`GET /api/v1/system/capabilities` reports:

- runtime: Node, platform, architecture, CPU count, total memory;
- image: sharp/libvips versions, 2560 proxy limit, supported formats;
- accelerators: NVIDIA (CUDA/TensorRT), AMD (ROCm), Intel (OpenVINO),
  Apple (CoreML), DirectML, or CPU;
- selection: active backend, device, whether it came from `auto` or `env`, and
  why;
- AI: configured flag and model names only — never the key or base URL.

Environment overrides:

| Variable               | Default | Meaning                                                                 |
| ---------------------- | ------- | ----------------------------------------------------------------------- |
| `GPU_BACKEND`          | `auto`  | `auto`, `none`, `cpu`, `cuda`, `rocm`, `openvino`, `coreml`, `directml` |
| `GPU_DEVICE`           | —       | Accelerator id, vendor, or index                                        |
| `GPU_WORKER_URL`       | —       | Future remote GPU worker; only the host is exposed                      |
| `GPU_PROBE_TIMEOUT_MS` | `1500`  | Upper bound for hardware probes                                         |

Detection is cached (~60 s) and must degrade to CPU, never fail the request.

## 3. Increment C — album projects and pages

### 3.1 Physical model

- Page size in millimetres, DPI, bleed and safe margins live on the project.
- Page layout is normalized to the trim box; pixels appear only at render time.
- Frames store normalized `x/y/width/height` plus optional physical photo size.
- Text elements belong to a page or a frame, never both.

### 3.2 Endpoints

| Method   | Path                                 | Purpose                                         |
| -------- | ------------------------------------ | ----------------------------------------------- |
| `GET`    | `/api/v1/albums`                     | List projects with page counts                  |
| `POST`   | `/api/v1/albums`                     | Create project, optionally with a template page |
| `GET`    | `/api/v1/albums/{id}`                | Project with ordered pages, frames, texts       |
| `PATCH`  | `/api/v1/albums/{id}`                | Update metadata with `revision` check           |
| `DELETE` | `/api/v1/albums/{id}`                | Delete project and children                     |
| `POST`   | `/api/v1/albums/{id}/pages`          | Append a page, optionally from a template       |
| `PATCH`  | `/api/v1/albums/{id}/pages/{pageId}` | Replace layout (frames/texts) atomically        |
| `DELETE` | `/api/v1/albums/{id}/pages/{pageId}` | Delete and renumber pages                       |
| `GET`    | `/api/v1/templates`                  | Built-in template summaries                     |
| `GET`    | `/api/v1/templates/{slug}`           | One template with frame geometry                |

- `PATCH /albums/{id}` requires the current `revision`; a stale value returns
  `409 revision_conflict` with the current revision.
- Page writes bump the project revision and `updatedAt`.
- Template slugs are stored in `albumPages.layout` JSON
  (`{ templateSlug, schemaVersion: 1 }`); the `layout_templates` table stays
  empty until custom templates ship.
- Built-in templates: A4 grids, 12-inch grids, feature and mixed layouts,
  free-form, and blank pages. Every frame is inside the page, positive-area, and
  carries millimetre photo sizes where possible.

### 3.3 Built-in template slugs

- `a4-portrait-4x6-grid`
- `a4-portrait-nine-grid`
- `square-12-nine-grid`
- `square-12-feature`
- `square-12-mixed`
- `a4-landscape-feature`
- `square-10-freeform`
- `a4-portrait-blank`

## 4. Increment D — designer UI

### 4.1 Albums list

- Real project list with search, page counts, physical size, DPI, status, and
  updated date.
- Create dialog: name, page preset, template, optional description.
- Empty, loading, and error states localized in English and Simplified Chinese.

### 4.2 Designer shell (next)

```text
context bar: album name · saved state · undo/redo · proof · export
┌──────────────┬──────────────────────────┬──────────────────┐
│ Assets       │ canvas (page at true     │ Inspector        │
│ Pages        │ aspect, bleed/safe       │ frame geometry   │
│ Templates    │ guides, frame selection) │ crop / look / AI │
├──────────────┴──────────────────────────┴──────────────────┤
│ filmstrip: page thumbnails · page count · zoom             │
└────────────────────────────────────────────────────────────┘
```

- Left rail switches between Assets, Pages, Templates; it does not stack.
- Canvas uses a neutral surface so photo colour is judged honestly.
- Inspector shows only the selected object; advanced controls collapse.
- Frames drag/resize with snapping; saves are debounced and revision-aware.
- Smart Enhance is a context action on a selection or batch; results enter a
  review panel with before/after and accept/reject.

### 4.3 Frame edit recipe and WebGL preview (increment E)

- `photo_frames.recipe` is nullable JSONB (`drizzle/0003_frame_recipe.sql`).
  The API validates it as `EditRecipeV1`; the database stores it opaquely.
- A recipe belongs to a placement, not the original. Template swaps keep the
  placed photo but clear the stale recipe because the opening changed.
- The designer opens a **Photo editor** dialog for the selected frame:
  - WebGL2 preview over the 2560 px proxy;
  - rotation (0/90/180/270), flips, fit-to-frame crop and crop sliders;
  - look preset plus exposure/contrast/saturation/temperature/tint/sharpen;
  - reset, proof, and save.
- The page canvas applies crop, rotation and flips exactly through an inner SVG
  viewBox, and approximates the look with CSS filters. The server proof remains
  authoritative; the canvas never claims byte-exact colour.
- Proofs use the frame's current recipe instead of a hard-coded neutral recipe.
- If WebGL2 is unavailable, the dialog falls back to a Canvas2D + CSS-filter
  preview instead of failing.

### 4.4 Smart Enhance v1 (increment F)

- Analysis v2 returns scene, recommended look and face count alongside the
  existing subject regions and crop recommendation.
- The photo editor exposes **Suggest look**; applying it writes the recommended
  look and, when rotation/flips are neutral, the validated crop.
- The designer exposes a page-level **Smart Enhance** review: bounded-concurrency
  analysis, scene/look/crop badges, per-frame selection, and one undoable apply.
- Recommendations are always advisory. The original and every unaccepted frame
  remain unchanged.

## 5. Acceptance criteria for this increment

- Proxy is generated once, cached, and served at ≤ 2560 px.
- A recipe round-trips through the API, renders deterministically, and the
  proof report returns finite ΔE/geometry values.
- Capabilities endpoint returns a selected backend on Linux, macOS, and
  Windows; CPU fallback works with no hardware.
- Albums can be created, listed, opened, edited, and deleted; pages can be
  added, reordered by renumbering, and saved with frames.
- Stale writes are rejected with `revision_conflict`.
- All new UI copy exists in `en` and `zh-CN`; no raw `<div>`/hardcoded colours.
- `format:check`, lint, typecheck, tests, and `next build` pass.

## 6. Out of scope for this increment

- Pixel-accurate print PDF export and ICC proofing (Phase 5).
- Manual makeup, body reshape, sky replacement, generative fill (Phase 6+).
- Real VLM scene/face analysis beyond the existing validated analysis path.
- Custom template authoring UI and template persistence beyond built-ins.

## 7. Parallel work split (2026-12-02)

| Track                          | Owner      | Files                                                                                         |
| ------------------------------ | ---------- | --------------------------------------------------------------------------------------------- |
| Edit proxy, recipe, proof, ΔE  | subagent A | `src/lib/edit/**`, `src/app/api/v1/assets/[id]/{proxy,proof}/**`, edit tests                  |
| Capabilities and accelerators  | subagent B | `src/lib/system/capabilities.ts`, `/api/v1/system/capabilities`, `env.ts`, capabilities tests |
| Album data layer and templates | subagent C | `src/lib/albums/**`, `/api/v1/albums/**`, `/api/v1/templates/**`, album tests                 |
| Albums list/create UI          | subagent D | `src/features/albums/**`, `/albums` page, i18n keys                                           |

Integration, designer canvas, documentation, and full verification are done by
the main session after the tracks land.
