# Colour management, CMYK and PDF/X — status and plan

Last checked: **2026-12-03**.

## What is implemented now

- Page JPEGs support **sRGB and generic CMYK**, encoded with the runtime's ICC
  profile (`sharp.withIccProfile('srgb'|'cmyk')`).
- The PDF catalog carries a matching **OutputIntent** (`GTS_PDFX`) with the
  embedded sRGB or generic CMYK profile.
- PDF pages carry MediaBox, BleedBox and TrimBox for trim + bleed.
- PDF includes XMP `pdfx:GTS_PDFXVersion="PDF/X-4"` metadata.
- PDF text is vector text with embedded OFL fonts.
- Colour values in the editor are sRGB hex values; the soft proof is the
  browser/canvas approximation.

## What is not implemented

- **Named print profiles**: FOGRA39, GRACoL 2013, Japan Color 2013 and custom
  profiles. Generic CMYK conversion exists but is not a characterised press
  condition.
- **Certified PDF/X-4** conformance: XMP/OutputIntent are present, but full
  preflight, output-condition matching and veraPDF/Ghostscript validation are
  still required.
- **PDF/X-1a/3** (CMYK-only, no transparency) if a lab requires it.
- Overprint, spot colours, registration marks and printer-specific marks.
- Soft-proof ΔE00 gates and physical proof workflow.

Do not advertise exported files as PDF/X until a preflight tool passes them.

## Proposed pipeline

1. **Profile registry**
   - Versioned ICC files with licence/redistribution notes.
   - Defaults: sRGB IEC61966-2.1; optional FOGRA39, GRACoL 2013, Japan Color
     2013, custom upload.
2. **Export setting**
   - `colorSpace: 'srgb' | 'cmyk'`
   - `outputProfile: string` (registry key)
   - `pdfx: 'none' | 'x4'` (and later `x1a`/`x3`)
3. **Conversion**
   - Render page in sRGB, then convert with LittleCMS via sharp/libvips to the
     output profile.
   - Embed the profile in each page image and in the PDF OutputIntent.
   - For CMYK JPEG, verify the PDF image colour space and profile.
4. **PDF/X metadata**
   - Add XMP packet with `pdfx:GTS_PDFXVersion`, output condition, trap/bleed
     boxes and document title.
   - Set OutputIntent subtype and condition identifier consistently.
5. **Preflight**
   - Run veraPDF (preferred) or Ghostscript in CI and before download.
   - Block download on conformance failure; surface the report.
6. **Proofing**
   - Soft proof in the designer (approximate).
   - Acceptance gates: preview vs server proof ΔE00 p95 ≤ 2.0 / max ≤ 4.0;
     proof vs physical print mean ≤ 3.0 / p95 ≤ 5.0.
7. **Tests**
   - Profile round-trip and CMYK channel checks.
   - PDF/X preflight fixture, page boxes, output intent and XMP assertions.
   - Regression fixtures for a known printer/paper combination.

## Dependencies and decisions

- Need redistributable ICC profiles with explicit licence terms.
- Need a preflight tool in CI/Docker (veraPDF is Java; Ghostscript is lighter but
  does not fully validate PDF/X).
- Print labs disagree on PDF/X level and RGB acceptance; make it a per-job
  setting, not a single global default.
- The current sRGB OutputIntent is a foundation, not a PDF/X certificate.

## Priority

1. sRGB OutputIntent + page ICC (done).
2. PDF/X-4 XMP + preflight.
3. CMYK profiles and conversion.
4. Soft proof and physical-proof acceptance.

## Runtime profile registry

`GET /api/v1/system/color-profiles` lists sRGB, generic CMYK and optional
FOGRA39/GRACoL/Japan Color profiles. AlbumForge does not bundle licensed press
profiles; mount them and set `ICC_PROFILE_DIR` or `ICC_PROFILE_FOGRA39`,
`ICC_PROFILE_GRACOL`, `ICC_PROFILE_JAPAN_COLOR`.

`POST /api/v1/albums/{id}/pages/{pageId}/soft-proof` compares sRGB and generic
CMYK renders with CIEDE2000. Named-profile proofing and physical proof
acceptance still require licensed profiles and a print workflow.
