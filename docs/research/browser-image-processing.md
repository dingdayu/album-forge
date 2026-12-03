# Browser-side image processing, recognition, and stylization

> **Product correction (2026-12-02):** AlbumForge is an open-source self-hosted
> family NAS tool, not a commercial 像素蛋糕 competitor. One-click automatic
> enhancement (scene-aware look, auto composition crop, subtle face detail) is
> a **core requirement**; a manual professional retouch suite is out of scope.
> See [README.md](./README.md) for the updated decisions and phasing.

**Status:** research note for AlbumForge Studio · **Date:** 2026-12-01 · **Scope:** Phase 3 editor preview, Phase 4 AI assistance, Phase 5 print export.

> **Evidence convention.** _Verified_ = checked against an official spec, vendor doc, repository, or package registry on 2026-12-01. _Estimate_ = engineering judgement, marked **(est.)**; verdicts are assessment. Sizes are uncompressed package/WASM payloads from unpkg/npm, not transfer sizes.

## Executive summary

Do not make the browser own pixels. The right architecture is hybrid and deliberately asymmetric:

- **Browser = preview + recipe.** Crop, rotate, flip, exposure, WB, contrast, saturation, curves, and seeded vignette run through one WebGL2 shader over a server-generated 2560 px sRGB proxy.
- **Server = authoritative pixels.** `sharp`/libvips renders print from the original with ICC conversion, 16-bit precision, and pinned versions; the tab never decodes a 45–120 MP original.
- **ML = server first.** The VLM and Smart Enhance pipeline stay server-side; face detection (0.25–3.8 MB) is the only clear tab win; background removal is desktop-only, opt-in WebGPU (44–114 MB). Mobile is view-only.
- **No browser batch in Phase 3.** Import already generates derivatives; a Worker/OPFS queue duplicates it and creates a second renderer. Mobile is view-only by product decision.
- **WebGL2 now, WebGPU later.** WebGL2 is universal and enough for proxy colour work; WebGPU is for ML/compute behind feature detection.

Canvas exposes sRGB/Display-P3, not arbitrary ICC; preview/export parity is the core promise.

## 1. Platform capabilities (late 2026)

| Capability                             | Status (verified)                                                                              | Constraint                                                                                          | Use                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------- |
| **WebGL2**                             | Universal                                                                                      | Mature; max texture typically 4096–16384 px                                                         | **Baseline** preview pipeline           |
| **WebGPU**                             | Chrome/Edge 113+; Android 121+; Safari 26; Firefox 141 Win / 145/147 macOS ARM [1][2][3]       | ≈87–89% global; absent older iOS/macOS, Firefox Linux/Android, many Linux GPUs; adapter may be null | Optional ML/compute only                |
| **WebNN**                              | Chromium-only, flags/origin trial [4][5][6]                                                    | No Safari/Firefox; not production-ready                                                             | Ignore until 2027                       |
| **WebCodecs / ImageDecoder / Streams** | Chrome 94+; Firefox 130/133+; Safari 26 / **no stable ImageDecoder** [7][9]; Streams universal | Safari needs `createImageBitmap` fallback                                                           | Optional proxy decode                   |
| **OffscreenCanvas / Workers**          | Chrome 69+, Firefox 105+, Safari 17+ [8]                                                       | Dedicated workers reliable                                                                          | Worker rendering (if batch)             |
| **WASM SIMD / threads**                | ≈96.8% / ≈97.2% [12][13]                                                                       | Threads need COOP/COEP + `SharedArrayBuffer`; COEP breaks third-party assets [18]                   | CPU fallback; avoid threads             |
| **OPFS / FS Access**                   | OPFS Baseline [11]; FS Access Chromium desktop only, ≈30.9% [10]                               | Quota/eviction; no Safari/Firefox/Android pickers                                                   | OPFS cache only; never require pickers  |
| **Canvas colour / formats**            | sRGB everywhere; `display-p3` Chromium 94+, Safari 15.1+ [14][15]                              | Only sRGB/P3; no arbitrary ICC; HEIC/TIFF inconsistent                                              | Preview sRGB; server owns ICC/HEIC/TIFF |

Adapters, memory, and colour are the constraints. Mobile is memory-bound: 120 MP RGBA is 480 MB before canvas copies, and iOS limits canvases **(est.)**. Edit proxies, never originals.

## 2. Libraries and engines

### 2.1 Pixel, geometry, filters

| Library                      | Payload (verified)                         | Maturity | Accel.            | Licence                            | Verdict                                        |
| ---------------------------- | ------------------------------------------ | -------- | ----------------- | ---------------------------------- | ---------------------------------------------- |
| **Custom Canvas2D + WebGL2** | ~0 KB                                      | —        | GPU               | —                                  | **Recommended**: one quad, one shader          |
| **PixiJS**                   | 8.23.0, tree-shakeable                     | GA       | WebGL2/WebGPU     | MIT                                | Only with a scene graph                        |
| **Three.js**                 | 0.187.0, 1.47 MB core                      | GA       | WebGL2/WebGPU     | MIT                                | Shader toolbox; overkill                       |
| **Konva**                    | 10.12.0, ~200 KB min                       | GA       | Canvas2D CPU      | MIT                                | Handles/hit-testing, not photo colour          |
| **Photon**                   | 0.3.3, 1.88 MB WASM                        | Active   | WASM CPU          | Apache-2.0                         | Worker utility; 8-bit RGBA, no ICC             |
| **image-js**                 | 1.7.1, ~0.5–1 MB **(est.)**                | GA       | JS CPU            | MIT                                | Analysis/ROI, too slow for live grading        |
| **wasm-vips**                | 0.0.19, 5.15 MB core (+3.8 HEIC, +2.2 JXL) | Early    | WASM SIMD/threads | MIT wrapper; libvips LGPL-2.1 [18] | Same engine as `sharp`; heavy, needs COOP/COEP |
| **magick-wasm**              | 0.0.46, 15.9 MB WASM                       | Active   | WASM CPU          | ImageMagick                        | Too large/slow                                 |
| **OpenCV.js**                | 5.0.0, 13.3 MB JS                          | Active   | WASM CPU          | Apache-2.0                         | CV only                                        |
| **glfx.js / regl**           | Dormant / 2.1.1, ~87 KB                    | Dormant  | WebGL1            | MIT                                | Avoid new work                                 |

Photon is not colour-managed; wasm-vips shares `sharp`'s engine but needs COOP/COEP and 5 MB **(est.)**.

### 2.2 ML runtimes

| Runtime                    | Payload (verified)                                                | Backends                                   | Licence    | Verdict                                   |
| -------------------------- | ----------------------------------------------------------------- | ------------------------------------------ | ---------- | ----------------------------------------- |
| **ONNX Runtime Web**       | 1.31.1; ~71 KB glue + 29.5 MB `jsep` WASM, 14.8 MB WASM-only [25] | WebGPU, WASM, WebGL (maint.), WebNN (flag) | MIT        | **Default** for custom ONNX               |
| **Transformers.js**        | 4.3.2; 588 KB min / 1.16 MB web                                   | WebGPU (v4 C++ runtime), WASM              | Apache-2.0 | Best ergonomics for HF vision models [26] |
| **MediaPipe Tasks Vision** | 1.2.3; 156 KB JS + 14.7 MB WASM                                   | GPU delegate, CPU                          | Apache-2.0 | **Best** for face/selfie tasks            |
| **Tesseract.js**           | 7.0.0; ~63 KB + 111 KB worker + ~4 MB core/lang                   | WASM CPU                                   | Apache-2.0 | Printed text only                         |

TF.js 4.22 has less momentum. ORT's matrix lists Safari as WebGPU-unsupported [4] although Safari 26 ships it; test Safari.

## 3. Model-based tasks in a tab

| Task                      | Model                         | Download (size)                           | Reality                                                                             | Licence            |
| ------------------------- | ----------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------- | ------------------ |
| **Portrait segmentation** | MediaPipe SelfieSegmenter     | 0.25 MB                                   | 33 ms CPU / 35 ms GPU, Pixel 6 [27]                                                 | Apache-2.0         |
| Person parts / classes    | SelfieMulticlass / DeepLab-V3 | 16.4 / 2.78 MB                            | 71 / 103 ms GPU, Pixel 6 [27]                                                       | Apache-2.0         |
| **Portrait matting**      | MODNet                        | 6.6 MB quantized / 25.9 MB fp32 [34]      | Fast; weaker hair edges                                                             | Apache-2.0         |
| **General foreground**    | `ormbg`                       | 44.3 MB quantized [31]                    | ~15 s/photo on 4-core CPU (reported)                                                | Apache-2.0         |
| **Best matte**            | BiRefNet Lite                 | 114.5 MB fp16 / 224 MB fp32 [30]          | WebGPU only; WASM reportedly OOMs; 17 storage buffers vs 16 on some GPUs (reported) | MIT                |
| **Click segmentation**    | SAM 2.1 Tiny / SlimSAM-77     | ~148 MB / ~14 MB [33]                     | Desktop only / CPU-capable, lower quality                                           | Apache-2.0         |
| **Face landmarks**        | MediaPipe Face Landmarker     | 3.76 MB                                   | 478 points, fast [28]                                                               | Apache-2.0         |
| **Printed OCR**           | Tesseract.js                  | ~4 MB core + language                     | Seconds/page; not handwriting [29]                                                  | Apache-2.0         |
| Embeddings                | CLIP ViT-B/32                 | 153.7 MB quant. / 606 MB fp32 [35]        | Too big for per-photo culling; server batch                                         | MIT                |
| Super-res / restoration   | Real-ESRGAN / GFPGAN          | ~60–70 MB **(est.)** / 300 MB+ **(est.)** | 150–330 ms/tile on M4 WebGPU [36]; restoration server-only                          | BSD-3 / Apache-2.0 |

Download, not inference, binds: 44 MB is ~18 s on 20 Mbps, 114 MB ~46 s **(est.)**. Self-host, hash, cache; server batch beats per-tab downloads at scale. BodyPix is legacy, PaddleOCR is heavy; aesthetic scoring and style transfer need small models below server quality, so skip them **(est.)**.

## 4. Architecture options

| Option                   | Pros                                                              | Cons                                                 | Fit       |
| ------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------- | --------- |
| **Browser-only**         | Offline, zero server cost                                         | Non-deterministic; ICC/HEIC/TIFF gaps; memory limits | Demo only |
| **Hybrid (recommended)** | Fast interaction; deterministic print; originals stay server-side | Requires strict recipe/renderer parity               | Phase 3–5 |
| **Server fallback**      | Handles weak clients and heavy ML                                 | Network dependency; queue latency                    | Phase 4–5 |

### Recommended flow

1. **Import (server).** `sharp` applies EXIF rotation, writes the 480 px thumbnail and 1600 px preview, plus a lazily generated **2560 px sRGB edit proxy** with ICC converted and metadata stripped.
2. **Edit (browser).** Load proxy + recipe. One WebGL2 shader applies exposure/WB/contrast/saturation/curves/vignette; crop/rotate/zoom are uniforms in normalised or mm coordinates. Interactions mutate only the recipe.
3. **Proof (server).** A "server proof" action posts the recipe; `sharp` renders 1024 px from the **original** with the same operation compiler. Record ΔE and geometry error.
4. **Export (server, Phase 5).** A print worker renders pages at project DPI from originals + recipes, converts to the output ICC, and writes PDF/JPEG; pin the container digest.
5. **AI (opt-in).** Server VLM stays default; on-device faces may suggest crops; nothing auto-applies.

**Proxy pixels, canonical recipe.** The proxy keeps the tab fast and colour-sane; the recipe is the contract both renderers consume.

**If batch is ever needed:** 2–4 dedicated workers, one OffscreenCanvas/WebGL2 context each, bounded queue, `AbortController` cancel, OPFS scratch, per-item progress; avoid `SharedArrayBuffer`.

## 5. Determinism, colour, and memory

- **Preview approximate, export authoritative:** ΔE2000 p95 ≤ 2 (SDR sRGB), geometry ≤ 0.25 px **(est.)**.
- **Do not chase pixel identity:** Canvas is 8-bit sRGB/P3; `sharp` works in 16-bit RGB with ICC. Measure parity.
- **No 3D LUTs in Phase 3:** `sharp` has `recomb`, `modulate`, `linear`, `gamma`, `tint`, `clahe`, but no 3D CLUT. Keep looks server-reproducible, or share one LUT kernel.
- **Seed grain/noise** with a recipe PRNG, or export-only.
- **Colour management is server-side:** `sharp` converts to sRGB and strips metadata; export attaches the printer profile (`withIccProfile('cmyk')` or vendor ICC) [16]. Confirm it.
- **Pin the renderer;** cross-architecture byte identity is not guaranteed. Determinism means the same pinned image + recipe + input, via golden images.
- **Never decode originals in-tab.** 24 MP RGBA = 96 MB; 45 MP = 180 MB; 120 MP = 480 MB. Textures ≤2048–4096 px.

## 6. Recommendation and phasing

| Phase         | Build                                                                                                                                                                                                                                                            | Skip                                                                                   |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **2/3 (now)** | Recipe schema + validator extending `src/lib/print/units.ts`; cached 2560 px sRGB proxy; WebGL2 preview (one quad, one shader); crop/rotate/flip/zoom, exposure, WB, contrast, saturation, curves, seeded vignette, sharpen preview; server proof + golden tests | Full-res canvas; 3D LUTs; ML in main bundle; browser PDF; wasm-vips/OpenCV/ImageMagick |
| **4**         | Lazy MediaPipe Face Landmarker for smart-crop suggestions; desktop-only background removal (`ormbg` 44 MB or BiRefNet Lite 114 MB) behind consent, adapter check, server fallback; server OCR evaluation                                                         | Auto-applied AI crops; mobile background removal; CLIP per-photo scoring in-tab        |
| **5**         | Server print renderer at DPI with ICC; optional GPU worker for ML batch (ORT CUDA/TensorRT) or super-resolution; `sharp` keeps geometry/colour                                                                                                                   | Print rendering in-browser; a second colour pipeline                                   |

Ship **WebGL2 preview + recipe compiler + parity tests** first, then the **server proof endpoint** for measurable parity.

## 7. Benchmark plan

| Metric                     | Method                                                             | Target                                           |
| -------------------------- | ------------------------------------------------------------------ | ------------------------------------------------ |
| Proxy decode + first paint | 1600/2560 px, cold/warm cache                                      | <150 ms cold, <50 ms warm **(est.)**             |
| Slider frame time          | rAF during continuous exposure/WB drag, 1024/2048/4096 px          | p95 <16 ms desktop, <33 ms mobile                |
| Full-res guard             | 45/100 MP decode in a throwaway tab                                | Must never occur in product flow                 |
| Preview vs export          | Same recipe via server `sharp`; ΔE2000 mean/p95, SSIM, geometry    | ΔE p95 ≤2; geometry ≤0.25 px                     |
| Determinism                | 10 renders + two machines; SHA-256                                 | Identical on same pinned image                   |
| Model cold start / memory  | Download + init + first inference; UA-specific memory, device-loss | <3 s warm cache (small models); no crash on 8 GB |
| Batch                      | 50 photos, 2–4 workers, cancel at 10                               | Linear scaling; cancel <500 ms                   |

Use real devices; headless Chromium misses Safari/iOS GPU and memory behaviour.

## 8. Risks and open questions

**Risks**

- **Colour mismatch** between preview and ICC print; mitigate with proof mode, measured ΔE, vendor profile early.
- **WebGPU fragmentation:** Safari 26 needs macOS/iOS 26; Firefox lacks Linux/Android; adapters may be blocklisted. Fall back to WebGL2/WASM; never gate editing on it.
- **Payload:** ORT WebGPU WASM alone is 29.5 MB; BiRefNet 114 MB. Lazy-load, self-host, cache, consent.
- **Licensing:** IMG.LY is AGPL-3.0 [32]; wasm-vips wraps LGPL-2.1 libvips [18]; OpenCV/ImageMagick have their own notices.
- **Two renderers drift:** every filter needs two implementations and a conformance test; enforce "no server equivalent, no ship".
- **Privacy / determinism:** self-host models and proxies; strip EXIF/GPS; pin the Docker digest and keep golden images.

**Open questions**

1. Desktop-first, or is mobile culling required?
2. What share of the library is HEIC/TIFF/Adobe RGB/ProPhoto?
3. Which printer profile (SWOP, FOGRA, vendor ICC) is the target?
4. Is 2560 px enough to judge sharpness, or is a 1:1 focus proof needed?
5. Does deployment have a GPU, or is a GPU worker hosted-only?
6. Is AGPL acceptable for an optional background-removal module?
7. What preview/export deviation is contractually acceptable?

## References

Accessed 2026-12-01.

1. WebGPU support — https://web.dev/blog/webgpu-supported-major-browsers
2. WebGPU implementation status — https://github.com/gpuweb/gpuweb/wiki/Implementation-Status
3. WebGPU — https://caniuse.com/webgpu
4. ORT Web WebGPU — https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html
5. ORT Web WebNN — https://onnxruntime.ai/docs/tutorials/web/ep-webnn.html
6. WebNN status — https://webmachinelearning.github.io/webnn-status/
7. WebCodecs — https://caniuse.com/webcodecs
8. OffscreenCanvas — https://caniuse.com/offscreencanvas
9. ImageDecoder — https://caniuse.com/mdn-api_imagedecoder
10. File System Access — https://caniuse.com/native-filesystem-api
11. OPFS (MDN) — https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system
12. WASM SIMD — https://caniuse.com/wasm-simd
13. WASM Threads — https://caniuse.com/wasm-threads
14. Canvas context attributes — https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getContextAttributes
15. Wide-gamut canvas (WebKit) — https://webkit.org/blog/12058/wide-gamut-2d-graphics-using-html-canvas/
16. sharp output/ICC — https://sharp.pixelplumbing.com/api-output
17. Photon — https://github.com/silvia-odwyer/photon
18. wasm-vips — https://github.com/kleisauke/wasm-vips
19. magick-wasm — https://github.com/dlemstra/magick-wasm
20. OpenCV.js — https://www.npmjs.com/package/@techstark/opencv-js
21. image-js — https://github.com/image-js/image-js
22. PixiJS filters — https://pixijs.com/8.x/guides/components/filters
23. Konva — https://www.npmjs.com/package/konva
24. glfx.js — https://github.com/evanw/glfx.js
25. ONNX Runtime Web — https://www.npmjs.com/package/onnxruntime-web
26. Transformers.js v4 — https://huggingface.co/blog/transformersjs-v4
27. MediaPipe Image Segmenter — https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter
28. MediaPipe Face Landmarker — https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker
29. Tesseract.js — https://github.com/naptha/tesseract.js
30. BiRefNet Lite ONNX — https://huggingface.co/onnx-community/BiRefNet_lite-ONNX
31. ormbg ONNX — https://huggingface.co/onnx-community/ormbg-ONNX
32. IMG.LY background removal (AGPL-3.0) — https://github.com/imgly/background-removal-js
33. WebSAM — https://github.com/Xevion/WebSAM
34. MODNet — https://huggingface.co/Xenova/modnet
35. CLIP ViT-B/32 — https://huggingface.co/Xenova/clip-vit-base-patch32
36. ORT WebGPU vs WASM (single-author) — https://macmyths.com/webgpu-vs-wasm-in-onnx-runtime-web-what-the-mac-test-found/
