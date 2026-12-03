# Image Processing Research — Synthesis for AlbumForge

**Date:** 2026-12-01 (updated 2026-12-02) · **Status:** research input for
Phase 3–5 · Companion notes:
[browser-image-processing.md](./browser-image-processing.md),
[gpu-image-processing.md](./gpu-image-processing.md),
[video-highlights.md](./video-highlights.md).

> **Product correction (2026-12-02).** AlbumForge is an **open-source,
> self-hosted family NAS album tool**, not a commercial competitor to 像素蛋糕.
> One-click automatic enhancement **is a core requirement**: scene-aware looks,
> automatic composition/crop correction, and subtle face beautification. What
> we should not build is a _manual professional retouch suite_ (makeup, body
> reshaping, generative fill, sky replacement) or per-export metering. The
> technical conclusions below remain valid; the product boundary changed.

## 1. Decision in one page

AlbumForge is a **photo-album production tool with automatic enhancement**, not
a professional retouching suite. The right architecture is asymmetric:

| Layer               | Owns                                    | Technology                                                                                               | Why                                                           |
| ------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Browser             | **Preview + edit recipe**               | One WebGL2 shader over a server-generated 2560 px sRGB proxy                                             | Fast, universal, no original decode, no second print renderer |
| Server (CPU)        | **Authoritative pixels + print**        | `sharp`/libvips from the immutable original, ICC, 16-bit, pinned versions                                | Deterministic, supports HEIC/TIFF/ICC, already shipped        |
| Server (VLM/ML)     | **Semantic analysis + auto-enhance**    | Existing AI SDK + Mastra `photo-analyst`; scene classifier; face/subject detection; optional ONNX models | No model downloads in the tab; structured JSON + cache        |
| Optional GPU worker | **Batch ML / heavy derivatives**        | ONNX Runtime GPU (CUDA/ROCm/DirectML/CoreML EPs) in a separate container                                 | Only when batch volume justifies hardware                     |
| Optional browser ML | **Face landmarks / light segmentation** | MediaPipe Tasks (lazy, 0.25–3.8 MB)                                                                      | Clear tab win; mobile is view-only                            |

**Do not** prioritise a manual 像素蛋糕-style pro retouch suite in Phase 3.
Manual makeup, body reshape, sky replacement and generative fill are a later,
opt-in advanced module. Also avoid a browser batch pipeline, full-resolution
canvas editing, and a second colour pipeline.

**Do** build a one-click **Smart Enhance** path: scene recognition → recommended
look → face/subject-aware crop → subtle face detail cleanup → batch preview and
user approval.

## 2. What 像素蛋糕 actually is (and is not)

Verified features include AI skin retouching, blemish removal, skeletal
face/body reshape, teeth/eyes/makeup, background/sky replacement, 16-bit RAW
and colour transfer, culling, presets, tethered shooting, generative tools and a
node-based studio workflow. Pricing is annual **plus per-export-image metering**
(¥299–¥18,800/year, with export quotas). Its value is a complete studio
retouching workflow, not album layout or print production.

For AlbumForge it is a **UX benchmark for one-click automation**, not a
competitor to clone. Comparable products (美图云修, Evoto, Imagen, Retouch4me,
Topaz, ON1/Luminar) converge on the same capability taxonomy. None composes
album pages or produces print-ready books. That is AlbumForge's lane.

## 3. Capability placement

| Capability                                           | Where                                                                  | Verdict                                   | Phase |
| ---------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------- | ----- |
| Crop / rotate / flip / zoom / position               | Browser preview; server renders recipe                                 | **Core**                                  | 3     |
| Exposure, WB, contrast, saturation, curves, vignette | Browser WebGL2 shader; server parity proof                             | **Core**                                  | 3     |
| Print ICC / 16-bit / DPI rendering                   | Server `sharp`/libvips only                                            | **Core**                                  | 5     |
| Face detection + landmarks                           | Browser MediaPipe (lazy) and/or server                                 | **High value** — face-aware crop, culling | 3/4   |
| Subject/face-aware crop recommendation               | Existing VLM + deterministic geometry                                  | **Core AI**                               | 4     |
| Scene recognition → recommended look                 | Server-first classifier/VLM + deterministic LUT                        | **Core auto-enhance**                     | 3/4   |
| Auto composition crop / zoom                         | Face/subject boxes + deterministic geometry                            | **Core auto-enhance**                     | 3/4   |
| Subtle face detail cleanup (skin/blemish/eye)        | Server CPU/GPU, low-strength defaults, user approval                   | **Core auto-enhance**                     | 4     |
| 3D LUT / film looks                                  | Server first; browser only after a shared LUT kernel                   | **Conditional** — no second renderer      | 3+    |
| Portrait matting / background removal                | Server MODNet (Apache-2.0); optional desktop-only WebGPU (AGPL module) | **Optional**                              | 4/5   |
| Face restoration / super-resolution                  | Server GPU worker, human-approved, new derived asset                   | **Optional print enhancement**            | 5     |
| Manual makeup / body reshape / generative fill       | Later optional advanced module                                         | **Deferred, low priority**                | 6+    |
| Sky replacement / relighting                         | Later optional advanced module                                         | **Deferred, low priority**                | 6+    |
| OCR for visible text / dates                         | Server VLM/PaddleOCR-class later                                       | **Conditional**                           | 4     |
| Browser batch processing                             | Not planned in Phase 3                                                 | **Skip**                                  | —     |

## 4. Browser findings that change the design

- **WebGL2 is the baseline**, not WebGPU. It is universal and sufficient for
  proxy colour work. WebGPU is broadly shipped but still platform-gated
  (Safari 26 on OS 26, no Firefox Linux/Android, blocklisted adapters); never
  gate editing on it.
- **WebNN is not production-ready** (Chromium flags/origin trial only).
- **Never decode originals in the tab**: 24 MP RGBA is 96 MB before canvas
  copies; 120 MP is 480 MB. Use a cached 2560 px sRGB proxy with ICC converted
  and metadata stripped.
- **Canvas is sRGB/Display-P3**, not arbitrary ICC. Preview is approximate;
  server export is authoritative. Measure ΔE2000 and geometry error.
- **Model download dominates on-device ML**, not inference: 44 MB ≈ 18 s on
  20 Mbps, 114 MB ≈ 46 s. Self-host, hash and cache; lazy-load behind consent.
- **Face detection is the clear tab win** (MediaPipe Face Landmarker, 3.76 MB;
  SelfieSegmenter 0.25 MB). Background removal is desktop-only, opt-in WebGPU,
  and heavier than it looks.
- **Mobile is view-only** for this product decision; do not ship heavy models or
  editing ML there. Show album pages, thumbnails and read-only metadata.

## 5. GPU findings that change the design

- **`sharp` remains the default.** It is deterministic, CPU-only, small and
  already integrated. GPU adds drivers, VRAM, container passthrough and model
  licenses.
- **ONNX Runtime GPU is the Phase B default** if a worker is needed; TensorRT
  only after profiling; avoid NVIDIA Maxine (SDK support pulled); CoreML EP is
  attractive for Apple-hosted self-deployments.
- **Acceleration must be auto-detected with manual override.** See §9.
- **License traps are real**: CodeFormer (S-Lab, non-commercial), face-parsing
  weights trained on CelebAMask-HQ (non-commercial), AnimeGANv3 (custom),
  RVM (GPL-3.0). Safe shortlist: MediaPipe, MODNet, BiRefNet, GFPGAN,
  Real-ESRGAN, LaMa, PaddleSeg — still verify each weight file.
- **Do not put nondeterministic AI in the print path** unless the user approves
  a derived asset with recorded provenance.

## 6. Recommended phased plan

### Phase 2/3 — now (no new infrastructure)

1. Add a **2560 px sRGB edit proxy** (cached, ICC-converted, metadata-stripped)
   alongside the existing 480 px thumbnail and 1600 px preview.
2. Define a **shared recipe schema** for crop/rotate/flip/zoom/colour/tone and
   auto-enhance decisions.
3. Implement one **WebGL2 preview shader** over the proxy; interactions mutate
   the recipe only.
4. Add a **server proof endpoint**: render 1024 px from the original with the
   same recipe; return ΔE/geometry metrics.
5. Add **Smart Enhance v1**:
   - scene classification (server/VLM) with a "natural" fallback;
   - deterministic look/LUT (server-rendered, browser preview via proxy);
   - face/subject-aware crop and zoom with confidence;
   - batch preview queue with accept/reject.
6. Use **MediaPipe Face Landmarker lazily** for face-aware crop guides if the
   editor needs it; keep it out of the initial bundle.
7. No browser batch, no full-resolution editing, no ML in the main bundle.

### Phase 4 — AI assistance + face detail

- Keep VLM analysis server-side and opt-in; adopt its subject regions/crop
  recommendations in the editor as **advisory overlays**.
- Ship one-click **Smart Enhance** for a selection: scene + look, face-aware
  crop/zoom, subtle skin/blemish/eye cleanup, then batch preview with
  accept/reject. Default strength is conservative; identity is preserved.
- Optional desktop-only background removal (`ormbg` or BiRefNet Lite) behind
  consent and capability checks; server MODNet fallback.
- No auto-applied crops, no mobile heavy models, no CLIP per-photo scoring in
  the tab.

### Phase 5 — print/export and optional GPU worker

- Server print renderer at project DPI from originals + recipes, ICC output,
  bleed/safe guides, PDF/images.
- Optional GPU worker container (ONNX Runtime GPU) for batch analysis,
  matting, or human-approved GFPGAN/Real-ESRGAN print enhancement.
- Every AI-derived asset gets provenance and a new storage key; originals stay
  immutable.

## 7. Benchmark and acceptance gates

| Gate                    | Target                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------- |
| Proxy first paint       | <150 ms cold / <50 ms warm (est.)                                                  |
| Slider frame time       | p95 <16 ms desktop / <33 ms mobile (view-only)                                     |
| Preview vs server proof | **ΔE00 p95 ≤ 2.0, max ≤ 4.0**; geometry ≤ 0.25 px                                  |
| Proof vs physical print | **ΔE00 mean ≤ 3.0, p95 ≤ 5.0** (paper/printer dependent)                           |
| Determinism             | Same pinned image + recipe + version → identical hash on same platform             |
| Model cold start        | Small models <3 s warm cache; no crash on 8 GB devices                             |
| Auto-enhance accuracy   | No dominant subject removed; face boxes preserved; scene label confidence reported |
| Batch (if ever)         | Linear scaling, cancel <500 ms, no `SharedArrayBuffer` requirement                 |
| Print                   | ICC profile applied; bleed/safe verified; golden images committed                  |

Test on real Safari/iOS and Windows/Linux Chrome; headless Chromium does not
reveal GPU/memory behaviour.

## 8. Cost and hardware (estimates)

| Option                  | Increment                      | Notes                                                             |
| ----------------------- | ------------------------------ | ----------------------------------------------------------------- |
| Phase 2/3 hybrid        | 1–2 engineer-weeks, zero infra | Proxy + WebGL2 + proof endpoint + tests                           |
| Auto-enhance v1         | 2–4 engineer-weeks             | Scene/look, crop scoring, batch review; CPU/VLM                   |
| Face detail cleanup     | 2–4 engineer-weeks             | Face parsing + frequency separation; GPU optional                 |
| Phase 5 GPU worker      | 2–4 engineer-weeks + GPU host  | RTX 4060 8 GB entry; 4070 12 GB sweet spot; CPU fallback required |
| Optional enhance plugin | evidence-gated                 | GFPGAN/Real-ESRGAN only with human approval                       |

## 9. Product decisions (2026-12-02)

| #   | Decision            | Chosen default                                                                                                                                                                  | Extensibility                                                                                                   |
| --- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | Print profile       | **sRGB IEC61966-2.1** for consumer photo-book export; optional CMYK proof with **FOGRA39** (EU), **GRACoL 2013** (US), **Japan Color 2013** (JP), or a vendor ICC               | Profile registry + custom ICC upload; PDF embeds the selected output profile                                    |
| 2   | Input formats       | JPEG, HEIC/HEIF, PNG, WebP, TIFF; iPhone Display-P3 and common phone/DSLR JPEG/HEIC                                                                                             | RAW (CR2/CR3, NEF, ARW, DNG, RAF, ORF, RW2) via embedded preview first, LibRaw decode later; original preserved |
| 3   | Sharpness judgement | **2560 px sRGB edit proxy** for composition/colour; **1:1 focus proof** for sharpness; print always from original                                                               | Optional 1:1 crop proof; effective-DPI warning below 300 (and below 200 for large formats)                      |
| 4   | Client scope        | **Desktop-first**; mobile is view-only, no ML                                                                                                                                   | Mobile culling could be added later; no browser batch requirement                                               |
| 5   | Acceleration        | **Auto-detect + manual override**: NVIDIA (CUDA/TensorRT), AMD (ROCm/DirectML), Intel (OpenVINO/DirectML), Apple (CoreML/Metal), CPU fallback                                   | `IMAGE_ACCELERATOR=auto                                                                                         | nvidia | amd | intel | apple | cpu`; expose capabilities; GPU worker optional |
| 6   | Licensing           | Recommend **AGPL-3.0-only** for the project; default background removal **MODNet (Apache-2.0)** server-side; optional **IMG.LY (AGPL-3.0)** browser module, disabled by default | If a permissive project is required, use **Apache-2.0** + MODNet/BiRefNet and omit AGPL modules                 |
| 7   | Colour tolerance    | **Preview vs server proof: ΔE00 p95 ≤ 2.0, max ≤ 4.0; proof vs physical print: mean ≤ 3.0, p95 ≤ 5.0**; geometry ≤ 0.25 px                                                      | Measure with a spectrophotometer; per-paper/profile overrides                                                   |

### What "auto enhance" means here

1. **Scene recognition** — landscape, portrait, food, night, beach, snow,
   indoor, event, pet, architecture; confidence + fallback to "natural".
2. **Look selection** — deterministic tone curve + 3D LUT/preset matched to the
   scene; strength slider; no generative content.
3. **Composition fix** — subject/face boxes → safe crop and zoom for the target
   frame; never removes the dominant subject; confidence + user preview.
4. **Face detail cleanup** — low-strength skin smoothing, blemish/eye/teeth
   cleanup; preserve identity; no reshape/makeup by default.
5. **Batch + review** — queue selected photos, show before/after thumbnails,
   accept/reject; apply only after approval (or an explicit "apply all").
6. **Determinism** — the accepted recipe is re-rendered by the server; AI never
   writes pixels directly into the original or the print path.

### Acceleration detection and selection

- **Server detection order:** NVIDIA (`nvidia-smi`), AMD (`rocm-smi`/`lspci`
  with ROCm), Intel (`lspci`/OpenVINO), Apple (`system_profiler`/CoreML),
  otherwise CPU. In containers, detect only what is actually passed through.
- **Override:** `IMAGE_ACCELERATOR=auto|nvidia|amd|intel|apple|cpu`; expose
  detected/selected providers at `/api/v1/system/capabilities` and in Settings.
- **Browser detection:** WebGL2 always; WebGPU capability probe; no ML on
  mobile. The editor must work with CPU/WebGL2 only.
- **Fallback:** every GPU task has a CPU path; a missing/unsupported accelerator
  logs a capability reason, never breaks import or viewing.

### Remaining open questions

1. Target paper/printer vendor and measured proof workflow.
2. HEIC/RAW share in the target family libraries; full RAW decode demand.
3. Whether face beautification needs a learned model beyond classical
   frequency separation for the accepted quality bar.
4. Which GPU/accelerator is present on the reference NAS; need a capability
   report from a real device.
5. Whether the optional AGPL browser background-removal module is shipped or
   server-side MODNet only.

## References

See the two companion notes for the full source list (official specs, vendor
docs, repositories, license files and pricing pages, accessed 2026-12-01):
[browser-image-processing.md](./browser-image-processing.md#references) ·
[gpu-image-processing.md](./gpu-image-processing.md#references).

Key sources include WebGPU/WebNN implementation status, ONNX Runtime Web/GPU
documentation, MediaPipe Tasks, MODNet/BiRefNet/GFPGAN/Real-ESRGAN license
files, 像素蛋糕 official feature/pricing pages, and Intel's Panther Lake
benchmark. Vendor performance claims are marked as such in the source notes.
UI research: [ui-design.md](./ui-design.md). Video highlight design (pending
approval): [video-highlights.md](./video-highlights.md).
