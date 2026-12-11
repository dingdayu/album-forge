# Print Specification

AlbumForge is a print-production tool: the page is a physical object, not a
screen canvas. This document defines the units, geometry and composition rules
that the editor, the database and the future renderer must share.

Status: the unit and geometry primitives in `src/lib/print/units.ts` are
implemented and tested. The template schema and transformation order below are
the **intended contract**; the validator, template seeder and renderer are not
implemented yet.

Related: [data model](./data-model.md), [architecture](./architecture.md),
[decisions](./decisions.md).

## 1. Physical units and page boxes

The source of truth is millimetres. Screen pixels are derived from an explicit
DPI and are never stored as layout geometry.

| Term            | Definition                                                            | Stored as                                                                                            |
| --------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Trim box**    | The finished page size after cutting                                  | `album_projects.page_width_mm`, `page_height_mm`; `layout_templates.page_width_mm`, `page_height_mm` |
| **Bleed**       | Extra artwork outside the trim on every edge, cut away after printing | `album_projects.bleed_mm` (default `3`)                                                              |
| **Media box**   | Trim + bleed on all four sides                                        | Derived: `page + 2 × bleed`                                                                          |
| **Safe margin** | Inner distance from trim where text/subjects must stay                | `album_projects.safe_margin_mm` (default `5`)                                                        |
| **Safe area**   | Trim inset by the safe margin on all four sides                       | Derived                                                                                              |
| **Gutter**      | Space between adjacent frames or pages                                | Template/project setting; not yet a dedicated column                                                 |
| **DPI**         | Output resolution in dots per inch                                    | `album_projects.dpi` (default `300`)                                                                 |

```
┌──────────────────────────────────────────┐  media box
│  bleed (3 mm)                            │
│   ┌──────────────────────────────────┐   │  trim box
│   │  safe margin (5 mm)              │   │
│   │   ┌──────────────────────────┐   │   │  safe area
│   │   │                          │   │   │
│   │   │      printable content   │   │   │
│   │   │                          │   │   │
│   │   └──────────────────────────┘   │   │
│   │                                  │   │
│   └──────────────────────────────────┘   │
│                                          │
└──────────────────────────────────────────┘
```

The defaults (`210 × 297 mm`, `300 dpi`, `3 mm` bleed, `5 mm` safe margin) are
schema defaults, not a product constraint. Square, landscape and custom albums
are expected.

Aspect ratio is always derived from millimetres:

```
aspect = widthMm / heightMm
```

## 2. Normalized frame geometry

`photo_frames` stores `x`, `y`, `width`, `height` as fractions of the **trim
box**:

- origin is top-left;
- `x, y ∈ [0, 1]`, `width, height ∈ (0, 1]`;
- the valid placement also requires `x + width <= 1` and `y + height <= 1`.
  PostgreSQL currently does **not** enforce the sum; the layout service must.

Converting to media coordinates for rendering:

```
trimW = pageWidthMm
trimH = pageHeightMm
mediaX = bleedMm
mediaY = bleedMm

frameMmX = x      × trimW
frameMmY = y      × trimH
frameMmW = width  × trimW
frameMmH = height × trimH

mediaFrameX = mediaX + frameMmX
mediaFrameY = mediaY + frameMmY
```

This makes a layout independent of preview size, zoom level or device pixel
ratio. The editor can render at any scale; only export needs the DPI.

### Why explicit `photo_width_mm` / `photo_height_mm`

A normalized frame describes **space on the page**. It does not say how large
the photograph itself is printed. `photo_frames.photo_width_mm` and
`photo_height_mm` record that physical size explicitly.

This matters because inch-based labels are ambiguous:

- "4-inch" may mean a 4 × 6 in print (101.6 × 152.4 mm, the common 4R), or a
  square 4 × 4 in print (101.6 × 101.6 mm), or a regional "4-inch" convention.
- "3-inch", "5-inch" and "6-inch" have similar overlaps: 5R is commonly
  5 × 7 in (127 × 177.8 mm); 6R is commonly 6 × 8 in (152.4 × 203.2 mm), while
  a 6 × 4 in print is the same size as 4R.
- The same nominal size can be portrait or landscape; orientation alone does not
  disambiguate the long and short edges.

Therefore templates store **both edges in millimetres**. A label such as "4-inch
nine-grid" is presentation text, never geometry. The reference layout image was
not present in the repository, so no canonical inch-to-mm mapping is encoded;
proportions remain configurable (see §10).

| Nominal label | Common interpretation (non-canonical) | Millimetres   |
| ------------- | ------------------------------------- | ------------- |
| 3-inch        | 3 × 3 in                              | 76.2 × 76.2   |
| 4-inch        | 4 × 6 in (4R)                         | 101.6 × 152.4 |
| 4-inch square | 4 × 4 in                              | 101.6 × 101.6 |
| 5-inch        | 5 × 7 in (5R)                         | 127.0 × 177.8 |
| 6-inch        | 6 × 8 in (6R)                         | 152.4 × 203.2 |

These are examples to show why labels are insufficient, not defaults.

## 3. TemplateDefinition v1 (draft)

`layout_templates.definition` is intended to hold this document. The relational
columns (`page_width_mm`, `page_height_mm`, `category`, `orientation`,
`version`, `schema_version`) duplicate the queryable top level; the JSON holds
the full composition. The schema below is a **draft** and is not enforced by
code yet.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://example.com/albumforge/schemas/template-definition-v1.json",
  "title": "AlbumForge TemplateDefinition v1",
  "type": "object",
  "required": ["schemaVersion", "page", "frames"],
  "additionalProperties": false,
  "properties": {
    "schemaVersion": { "const": 1 },
    "name": { "type": "string", "minLength": 1 },
    "category": {
      "enum": ["grid", "mixed", "feature", "freeform", "blank", "custom"]
    },
    "orientation": { "enum": ["portrait", "landscape", "square"] },
    "page": {
      "type": "object",
      "required": ["widthMm", "heightMm"],
      "additionalProperties": false,
      "properties": {
        "widthMm": { "type": "number", "exclusiveMinimum": 0 },
        "heightMm": { "type": "number", "exclusiveMinimum": 0 },
        "bleedMm": { "type": "number", "minimum": 0 },
        "safeMarginMm": { "type": "number", "minimum": 0 }
      }
    },
    "defaults": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "gutterMm": { "type": "number", "minimum": 0 },
        "outerMarginMm": { "type": "number", "minimum": 0 },
        "framePaddingMm": { "type": "number", "minimum": 0 },
        "border": { "$ref": "#/$defs/border" },
        "caption": { "$ref": "#/$defs/caption" }
      }
    },
    "frames": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/$defs/frame" }
    }
  },
  "$defs": {
    "frame": {
      "type": "object",
      "required": ["id", "x", "y", "width", "height", "photoWidthMm", "photoHeightMm"],
      "additionalProperties": false,
      "properties": {
        "id": { "type": "string", "minLength": 1 },
        "x": { "type": "number", "minimum": 0, "maximum": 1 },
        "y": { "type": "number", "minimum": 0, "maximum": 1 },
        "width": { "type": "number", "exclusiveMinimum": 0, "maximum": 1 },
        "height": { "type": "number", "exclusiveMinimum": 0, "maximum": 1 },
        "photoWidthMm": { "type": "number", "exclusiveMinimum": 0 },
        "photoHeightMm": { "type": "number", "exclusiveMinimum": 0 },
        "paddingMm": { "type": "number", "minimum": 0 },
        "border": { "$ref": "#/$defs/border" },
        "caption": { "$ref": "#/$defs/caption" }
      }
    },
    "border": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "widthMm": { "type": "number", "minimum": 0 },
        "color": { "type": "string", "minLength": 1 },
        "radiusMm": { "type": "number", "minimum": 0 }
      }
    },
    "caption": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "enabled": { "type": "boolean" },
        "kind": {
          "enum": ["caption", "date", "description", "title", "free"]
        },
        "alignment": { "enum": ["left", "center", "right"] },
        "typography": { "type": "object" }
      }
    }
  }
}
```

Semantic checks that JSON Schema cannot express and that a validator must add:

- `x + width <= 1` and `y + height <= 1` for every frame (tolerance `1e-9`);
- unique frame ids;
- no overlapping frames unless the template category is `freeform`/`mixed`
  and overlap is intentional;
- `photoWidthMm / photoHeightMm` consistent with the frame aspect ratio when
  the frame is meant to be filled exactly;
- frames inside the safe area when the template promises a safe layout.

Compact example — two 4R landscape prints on A4 portrait:

```json
{
  "schemaVersion": 1,
  "name": "Two 4R landscape",
  "category": "grid",
  "orientation": "portrait",
  "page": {
    "widthMm": 210,
    "heightMm": 297,
    "bleedMm": 3,
    "safeMarginMm": 5
  },
  "defaults": {
    "gutterMm": 10,
    "framePaddingMm": 2,
    "border": { "widthMm": 1, "color": "paper" },
    "caption": {
      "enabled": true,
      "kind": "caption",
      "alignment": "center"
    }
  },
  "frames": [
    {
      "id": "top",
      "x": 0.13714,
      "y": 0.06734,
      "width": 0.72571,
      "height": 0.34209,
      "photoWidthMm": 152.4,
      "photoHeightMm": 101.6
    },
    {
      "id": "bottom",
      "x": 0.13714,
      "y": 0.4431,
      "width": 0.72571,
      "height": 0.34209,
      "photoWidthMm": 152.4,
      "photoHeightMm": 101.6
    }
  ]
}
```

`0.72571 × 210 = 152.4 mm`; `0.34209 × 297 = 101.6 mm`. The example is
illustrative; exact rounding should be generated from millimetres, not typed by
hand.

## 4. Non-destructive transformation semantics

A transformation is a recipe applied to an immutable original. The same recipe
must drive editor previews and final export, otherwise the print will not match
the screen.

**Normative composition order** (intended; must be implemented once in a shared
transform module):

1. **EXIF orientation normalisation.** Apply the EXIF orientation so the
   working image is upright. Orientation remains metadata; it is not a
   user-visible destructive edit.
2. **Crop.** Apply `crop_x`, `crop_y`, `crop_width`, `crop_height`, normalized
   to the upright original (top-left origin).
3. **Rotate.** Rotate the cropped result by `rotation_degrees` around its
   centre; expand the bounding box as needed.
4. **Flip.** Apply `flip_horizontal` and/or `flip_vertical` to the rotated
   result.
5. **Zoom / pan.** Apply `zoom` (`> 0`) and `offset_x` / `offset_y` in the
   cropped, rotated, flipped coordinate space. Offsets are a fraction of the
   cropped dimensions; the transform module must clamp so no blank edge enters
   the visible frame.
6. **Fit and clip.** Place the result into the frame using `cover` semantics
   (preserve aspect ratio, fill the frame, centre, clip overflow), after
   applying `padding_mm` and border. `contain` may be offered for special
   layouts but is not the default for photo frames.

Rules:

- **Crop first.** A later zoom is a zoom of the cropped image, not of the
  original. This keeps `crop_*` meaningful when a user zooms.
- **Rotation and flips are not cumulative pixel operations.** They are
  parameters; changing one never requires re-quantising the original.
- **Aspect ratio gate.** If `aspect_ratio` is set, the cropped/rotated result
  must match it within tolerance before fit; otherwise the frame's own aspect
  (`width/height` scaled to mm) is the target.
- **No hidden second crop.** The renderer may clip overflow for `cover`, but it
  must not silently change the stored crop.

### Validation gates

| Gate           | Rule                                                                | Where                                             |
| -------------- | ------------------------------------------------------------------- | ------------------------------------------------- |
| Crop finite    | All four values finite                                              | `isValidNormalizedCrop`                           |
| Crop in bounds | `x,y >= 0`, `w,h > 0`, `x+w <= 1`, `y+h <= 1`                       | DB `CHECK` + `isValidNormalizedCrop`              |
| Zoom           | `> 0`                                                               | DB `CHECK`                                        |
| Aspect ratio   | `null` or `> 0`                                                     | DB `CHECK`                                        |
| Rotation       | Finite; normalise to `[0, 360)`                                     | Service (not yet enforced)                        |
| Frame          | `0 <= x,y`, `w,h > 0`, `x+w <= 1`, `y+h <= 1`                       | DB partially; service must complete               |
| Photo size     | `photo_width_mm > 0`, `photo_height_mm > 0` when a photo is present | DB allows `NULL`; service must require for render |
| DPI            | Positive finite integer                                             | DB + `pxFromMm`                                   |
| Resolution     | Source crop pixels sufficient for target photo at project DPI       | Service policy (planned)                          |

Recommended resolution policy: compute effective DPI of the placed crop; warn
below the project DPI, hard-block below a configurable floor (for example
150 DPI) at export. The exact floor is an open decision; it must not be silently
ignored.

## 5. Pixel mathematics

Base conversion:

```
px = (mm / 25.4) × dpi
mm = (px × 25.4) / dpi
```

For a page:

```
mediaWidthMm  = pageWidthMm  + 2 × bleedMm
mediaHeightMm = pageHeightMm + 2 × bleedMm

pageWidthPx   = mediaWidthMm  / 25.4 × dpi
pageHeightPx  = mediaHeightMm / 25.4 × dpi
```

For a placed photo:

```
targetWidthPx  = photoWidthMm  / 25.4 × dpi
targetHeightPx = photoHeightMm / 25.4 × dpi
```

For a crop of an original:

```
sourceCropWidthPx  = round(cropWidth  × originalWidthPx)
sourceCropHeightPx = round(cropHeight × originalHeightPx)

effectiveDpiX = sourceCropWidthPx  / (photoWidthMm  / 25.4)
effectiveDpiY = sourceCropHeightPx / (photoHeightMm / 25.4)
effectiveDpi  = min(effectiveDpiX, effectiveDpiY)
```

### Worked example

A 4R landscape print is **152.4 × 101.6 mm** (6 × 4 inches) at **300 DPI**:

```
targetWidthPx  = 152.4 / 25.4 × 300 = 6 × 300 = 1800 px
targetHeightPx = 101.6 / 25.4 × 300 = 4 × 300 = 1200 px
```

On an A4 portrait page (210 × 297 mm) with 3 mm bleed:

```
mediaWidthMm  = 210 + 6 = 216 mm  → 2551.18 px
mediaHeightMm = 297 + 6 = 303 mm  → 3578.74 px
```

A frame at `x = 0.13714`, `width = 0.72571` starts at
`0.13714 × 210 = 28.8 mm` from the trim edge and is `152.4 mm` wide. At 300 DPI
that is `340.157 px` from the trim edge and `1800 px` wide. The renderer rounds
only when producing the final raster; layout math stays in floating-point mm.

If the original is 6000 × 4000 px and the crop is the full frame
(`crop_width = 1`, `crop_height = 1`), the effective DPI is
`6000 / 6 = 1000` horizontally and `4000 / 4 = 1000` vertically — far above
300 DPI, so no upscaling is needed. A 1200 × 800 px crop would yield only
`200 DPI` and should trigger a warning.

## 6. AI crop contract

AI may propose a crop, but never owns the pixels or the final decision.

Request payload (conceptual):

```json
{
  "assetId": "…",
  "kind": "crop",
  "targetAspectRatio": 1.5,
  "promptVersion": "crop-v1"
}
```

Expected provider result:

```json
{
  "crop": { "x": 0.05, "y": 0.1, "width": 0.8, "height": 0.8 },
  "rotationDegrees": 0,
  "confidence": 0.87,
  "rationale": "Horizon level; subject centred."
}
```

Contract:

1. `crop` is normalized `0..1` against the **upright original**, top-left
   origin, with the same meaning as `photo_transformations.crop_*`.
2. `x, y, width, height`, `rotationDegrees` and `confidence` must be finite
   numbers. `confidence ∈ [0, 1]`.
3. The server validates with `isValidNormalizedCrop` **and** re-checks the
   aspect ratio against the target. A malformed or out-of-bounds box is
   rejected, not clamped silently.
4. The result is stored in `ai_analyses` with `provider`, `model`,
   `prompt_version` and `input_hash`. It is not applied automatically.
5. Applying it creates a new `photo_transformations` row with
   `is_ai_generated = true` and `ai_analysis_id` set. The original and any
   existing user crop remain intact.
6. **Never auto-discard subjects.** If the model reports detected people,
   faces or salient subjects outside the proposed crop, the UI must surface
   that conflict and require explicit confirmation. A crop suggestion is advice,
   not a deletion mechanism.
7. Deterministic geometry is the source of truth. The model's own claim that a
   box is valid is ignored if the math disagrees.

## 7. Export requirements

The renderer is implemented; `export_jobs` stores the resolved settings for
reproducibility.

| Requirement       | Detail                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------- |
| Physical fidelity | Render each page at `mm` dimensions and project DPI; never at preview pixels           |
| Media size        | Trim + 2 × bleed; include bleed artwork, crop marks optional                           |
| Safe area         | Guides in editor/preview only; never burned into output                                |
| Photo placement   | Apply the normative transformation order; clip `cover` overflow to the frame           |
| Resolution        | Embed images at least at target DPI where possible; report effective DPI               |
| PDF               | One page per album page, exact page boxes, embedded fonts, images at target resolution |
| Images            | One raster per page (or per range) at media size and DPI, lossless where practical     |
| Reproducibility   | Persist the full resolved settings in `export_jobs.settings`                           |
| Page range        | Honour `export_jobs.page_range`; empty means all pages                                 |
| Progress          | Update `progress` 0–100 and terminal `status`; store `error` on failure                |
| Output            | Write to storage under a server-generated key; never expose host paths                 |

sRGB ICC and a PDF OutputIntent are implemented. CMYK/FOGRA profiles, XMP PDF/X
metadata, preflight, overprint and printer-specific marks are **not** implemented
yet; see `print-color.md`. Do not claim PDF/X until preflight passes.

Current status:

- implemented: page renderer, PDF writer, image compositor, crop application,
  raster text overlay, bleed artwork, crop marks, MediaBox/BleedBox/TrimBox,
  sRGB ICC profile + PDF OutputIntent, validation and synchronous download;
- implemented: `export_jobs` worker, progress, cancellation, retry and retained
  artifacts;
- implemented: vector PDF text with embedded fonts, generic CMYK, XMP PDF/X
  metadata and OutputIntent;
- not implemented: FOGRA/GRACoL/Japan Color profiles, PDF/X preflight and
  printer-specific marks.

### Individual photo prints

A second export mode prints each placed frame on its own photo paper instead of
rendering the album page:

| Item              | Value                                                                   |
| ----------------- | ----------------------------------------------------------------------- |
| 4-inch (China)    | 76.2 × 101.6 mm (3 × 4 in)                                              |
| 4R                | 101.6 × 152.4 mm (4 × 6 in)                                             |
| Pixels at 300 DPI | 900 × 1200 (4-inch portrait) / 1200 × 1800 (4R portrait)                |
| Fit               | `cover`, centred; the frame recipe is applied from the original first   |
| Output            | one sRGB JPEG per placement, DPI recorded in JPEG metadata, ZIP archive |
| Naming            | `p<page>-f<frame>.jpg`, ordered by page and frame position              |

`orientation=auto` follows the frame's physical aspect on the page. The album
page and the individual print are therefore two renderings of the same frame;
the print is not a crop of the page raster.

The `album-33-nine-grid-4cun` template uses exactly these 76.2 × 101.6 mm
openings, so the designer shows the print crop directly. Both the synchronous
endpoint and the background `images` export job produce the same JPEGs and ZIP.

### Text layout, rich text and auto-fit

Text boxes store a normalized width and height in millimetres. The shared
wrapper (`src/lib/text/wrap.ts` and `rich-text.ts`) breaks lines with a
font-independent width estimate; the canvas, JPEG proof and vector PDF all use
the same result. Inline `**bold**`, `*italic*`, `{c:#hex}colour{/c}` and
`{s:mm}size{/s}` markers are rendered as styled runs, whole-box emphasis is
stored in typography, and `autoFit` derives the base font size from the box
width/height. Explicit inline sizes scale by the same factor as the auto-fit
base size, so shrinking a box keeps the relative type hierarchy. Text content is clipped to the text box in the canvas, JPEG proof
and PDF. Text z-order is stored in the typography JSON; frame z-order uses
`photo_frames.z_index`.

## 8. Validation checklist for a template

A template is printable only when all of these pass:

- [ ] `schemaVersion` is known.
- [ ] Page width/height/bleed/safe margins are finite and non-negative
      (width/height strictly positive).
- [ ] Every frame id is unique.
- [ ] Every frame is inside the trim box: `x >= 0`, `y >= 0`, `x+w <= 1`,
      `y+h <= 1`.
- [ ] Every frame declares positive `photoWidthMm` and `photoHeightMm`.
- [ ] Photo aspect ratio matches the frame aspect ratio within tolerance, or the
      template explicitly documents a `contain`/mat treatment.
- [ ] Frames intended to be safe stay inside the safe area.
- [ ] Gutters/margins are non-negative and produce no unintended overlap.
- [ ] Border and padding do not consume the entire photo area.
- [ ] Caption boxes fit their text at the minimum supported font size.

## 9. Reference layout image

The product reference layout image was **not present in the repository** (the
repository contains UI screenshots under `docs/images` and a favicon; no layout
reference was supplied). Template proportions are therefore configurable data,
not hard-coded constants. This remains an open decision:
once the reference is supplied, its exact page size, grid proportions, gutters
and photo sizes should be captured as seeded `TemplateDefinition` documents and
verified against a rendered proof.

## 10. Open print decisions

| Decision                                      | Current state                     | Needed by                |
| --------------------------------------------- | --------------------------------- | ------------------------ |
| Canonical inch ↔ mm table per product family  | Not encoded                       | Phase 3 template seeding |
| Exact page sizes and orientation mix          | A4 defaults only                  | Phase 3                  |
| Gutter storage (project vs template vs frame) | Template JSON / project settings  | Phase 3                  |
| Minimum effective DPI policy                  | Not implemented                   | Phase 5                  |
| Colour space and ICC profiles                 | Not decided                       | Phase 5                  |
| Crop marks / registration marks               | Not decided                       | Phase 5                  |
| PDF engine and font embedding                 | Not chosen                        | Phase 5                  |
| EXIF orientation vs crop coordinate origin    | Rule stated here; not implemented | Phase 2                  |
