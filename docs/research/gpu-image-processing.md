# GPU Image Processing, Filters & Intelligent Retouching — Research for AlbumForge Studio

> **Product correction (2026-12-02):** AlbumForge is an open-source self-hosted
> family NAS tool, not a commercial 像素蛋糕 competitor. One-click automatic
> enhancement (scene-aware look, auto composition crop, subtle face detail) is
> a **core requirement**; a manual professional retouch suite is out of scope.
> See [README.md](./README.md) for the updated decisions and phasing.

**Date:** 2026-12-01 · **Status:** research input for Phase 3–5 planning. Claims marked **[V]** (verified against sources in §7) or **[E]** (estimate).

---

## 1. Executive summary

AlbumForge's product is **album composition, print, and one-click automatic enhancement** — not a manual professional retouching suite. 像素蛋糕-style manual retouching is a separate product category (subscription + per-image billing, proprietary models) we should not clone; its one-click automation UX is a useful benchmark. The GPU capabilities worth adding are narrow:

1. **Face/subject-aware geometry** — face detection, landmarks and light segmentation driving face-aware crop, safe-crop scoring and culling. Small models (3–30 MB) run in the **browser via WebGPU** and/or on CPU; highest value-per-effort.
2. **Deterministic stylization** — 3D LUTs and tone curves in the existing recipe system: cheap, print-safe, cacheable, no neural nets.
3. **An optional server GPU worker** for batch analysis and heavy derivatives (matting, restoration / super-resolution for print enlargement), behind existing job/caching patterns.

Automatic scene-aware looks, face-aware crop, and subtle face detail cleanup are **in scope** (see the synthesis decisions). Manual generative fill, makeup, body reshape, sky replacement and relighting remain **out of scope**: non-deterministic, license-risky, misaligned with print. Phases: **(A)** sharp CPU + browser WebGL2 preview (WebGPU optional) + face-aware crop + Smart Enhance v1; **(B)** optional ONNX Runtime GPU worker; **(C)** opt-in AI "restore/enhance" plugin (GFPGAN/Real-ESRGAN class) with human approval.

---

## 2. 像素蛋糕 (PixCake) — what it actually does

**Product & capabilities [V]** — professional AI retouching for studios/影楼 by Xiamen Truesight Technology (厦门真景科技) on Windows/macOS/iPad/iOS/Android. Features (official pages): AI skin retouching ("中性灰磨皮" — neutral-gray dodge & burn with claimed texture preservation), blemish removal, face/body reshaping ("3D骨骼点" skeletal points), teeth repair, background cleaning/replacement, sky replacement, 16-bit "AI RAW engine" (ProPhoto, 2000+ camera profiles), AI color transfer (AI追色), batch presets, tethered shooting, generative tools (fill, object/people removal, old-photo repair), AI culling (closed eyes/blur/expression/composition), and a node-based automation workflow (beta) with ERP/folder triggers.

**Performance/architecture claims.** The "方糖引擎 2.0" is described as GPU-accelerated; launch press (2023) claimed **1.3 billion pixels/second**; v10 claims +300 % import / +50 % export — **[V that these are vendor claims]**, treat as marketing. Intel's benchmark (2026-03, Panther Lake) reports **100 retouched images in under 5 minutes (~3 s/image, +145 % throughput)** on a "local compute primary, cloud assist" architecture **[V, vendor-co-published]**. A third-party AI-generated page describes a "semi-cloud" split with mandatory internet; **[E, unverified]**.

**Pricing [V]** (official payment page): per-exported-image billing on annual plans — ¥299/yr (800 exports) → ¥3,680 (12,000) → ¥9,980 (36,000) → ¥18,800 (90,000); creative points for AIGC tools (e.g. generative fill 15 pts); previews and re-exports free via content-hash dedup; mobile ¥19.9/mo for 40 images. Category economics: **recurring + per-image metering**, opposite of self-hosted AlbumForge.

### Comparables — capability matrix

| Product          | Delivery / compute                                                                | Core capabilities                                                                                               | Billing                                          |
| ---------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 像素蛋糕 PixCake | Desktop apps, hybrid local+cloud **[V/E]**                                        | Skin retouch, reshape, teeth/eyes/makeup, background/sky, RAW/color, generative, culling, presets, workflow/ERP | Annual + per-image **[V]**                       |
| 美图云修 (Meitu) | Desktop; **cloud-dependent** (imports upload first; export needs network) **[V]** | Same category set; claims 1,000 images/hour, 30k+ studios; GTX 1060+ 6 GB **[V]**                               | Per-image / subscription **[V]**                 |
| Evoto            | Desktop (Win/mac), GPU optional (RTX 3060 rec.), internet required **[V]**        | Portrait suite, clothing, background, color, generative (beta), tethering                                       | Credits, from 1/photo **[V]**                    |
| Imagen           | Cloud only **[V]**                                                                | Personalized AI profiles, culling, per-tool add-ons                                                             | PAYG $0.05/photo + $7/mo, or $129–165/mo **[V]** |
| Retouch4me       | Local plugins (GPU 4 GB or OpenCL CPU); offline perpetual **[V]**                 | 15 plugins: Heal, Dodge&Burn, Skin Tone, Teeth, Eyes, Stray Hairs, Backdrop, Fabric…                            | One-time $87–179/plugin **[V]**                  |
| Topaz Photo AI   | Desktop, **6 GB VRAM min, 8 GB for generative local** **[V]**                     | Denoise/sharpen/upscale/face recovery                                                                           | Perpetual/subscription **[V]**                   |
| ON1 / Luminar    | Desktop local **[V, vendor page]**                                                | Enhancement, masking, portrait AI, generative erase, sky swap, upscale                                          | One-time $99.99 / $129–199 **[V]**               |

**Category conclusion [V]:** leaders converge on the same taxonomy; differentiators are model quality, throughput and workflow integration (culling → retouch → export/ERP). None is an album/print composition tool — that adjacency is AlbumForge's lane; retouching is a **plugin boundary**, not a feature roadmap.

---

## 3. GPU compute stacks for an image pipeline

| Stack                               | Where                | License                                              | Assessment for AlbumForge                                                                                    |
| ----------------------------------- | -------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| sharp / libvips                     | CPU (SIMD, threaded) | Apache-2.0 (sharp); libvips LGPL-2.1+ (dynamic link) | **Keep as default.** 0.3–1 s per 24 MP derivative **[E]**; deterministic, no drivers, tiny image             |
| ONNX Runtime GPU (CUDA/TensorRT EP) | Server GPU           | MIT                                                  | **Phase B choice.** GPU packages track CUDA 13.0 from v1.27 (12.8 variants); cuDNN 9.x; pin versions **[V]** |
| TensorRT / TensorRT-OSS             | Server NVIDIA        | Apache-2.0 (OSS)                                     | Only if batch throughput demands; per-GPU-arch engine builds; defer **[V license]**                          |
| OpenVINO                            | CPU/iGPU (Intel)     | Apache-2.0                                           | Optional CPU-inference fallback                                                                              |
| DirectML / CoreML+Metal / ROCm      | Win / Apple / AMD    | Vendor                                               | Reach via ONNX Runtime EPs, not native code; CoreML EP fits Mac-hosting self-hosters **[E]**                 |
| Vulkan compute (ncnn)               | Desktop/mobile       | MIT                                                  | Low-level; not worth it vs ORT **[E]**                                                                       |
| WebGPU (ORT Web)                    | Browser              | W3C/MIT                                              | **Phase A.** Chrome/Edge out-of-box; Firefox flag; Safari preview **[V]**                                    |
| NVIDIA Maxine                       | Server/desktop       | Proprietary                                          | **Avoid**: SDK repos pulled from GitHub in 2025; moved toward NIM/AI Enterprise **[V forum evidence]**       |
| FFmpeg / OpenCV-CUDA / GStreamer    | CPU/GPU              | Apache/LGPL mix                                      | Video-centric; unnecessary for stills **[E]**                                                                |

**Local desktop vs server vs Apple Silicon [E]:** desktop GPU (the PixCake/Evoto model) cuts latency and privacy egress but splits logic across clients; a server GPU worker centralizes batch work in the deployment; Apple Silicon gives self-hosters ~⅓–½ of mid-RTX throughput for small models via CoreML/MPS. Docker GPU passthrough needs the NVIDIA Container Toolkit + host driver; quantize to FP16 (INT8 where quality allows) to fit 8 GB-class cards.

---

## 4. AI model candidates

| Capability                        | Candidate                                                                                     | Size / VRAM / latency (all **[E]** unless noted)        | License (**[V]** via repo)                                                                    | Verdict                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Face detect + landmarks           | MediaPipe face landmarker                                                                     | ~3–6 MB; <10 ms GPU / 20–50 ms CPU @512; browser-native | Apache-2.0 **[V]**                                                                            | **Adopt (A/B)** — face-aware crop & culling                              |
| Face parsing                      | BiSeNet face-parsing                                                                          | ~30 MB; ~10–30 ms GPU                                   | MIT code **[V]**; weights trained on **CelebAMask-HQ (non-commercial research only)** **[V]** | Caution — commercial-use landmine; prefer PaddleSeg (Apache-2.0)         |
| Portrait matting                  | MODNet                                                                                        | ~25 MB ONNX; 15–40 ms GPU, ~150–300 ms CPU @512         | Apache-2.0 **[V]**                                                                            | **Adopt (B)** — subject cutouts if needed                                |
| Robust Video Matting (RVM)        | —                                                                                             | video-oriented                                          | **GPL-3.0** code **[V]**                                                                      | Skip (viral license, wrong modality)                                     |
| High-quality matting              | BiRefNet                                                                                      | 100s of MB; ~0.5–2 s GPU                                | MIT **[V]**                                                                                   | Later (B/C), server-only                                                 |
| Face restoration                  | GFPGAN v1.4                                                                                   | ~350 MB; ~0.3–1 s per face crop GPU                     | Apache-2.0 (Tencent, 3rd-party exceptions) **[V]**                                            | **Candidate (C)** — print-enlargement restore, human-approved            |
| —                                 | CodeFormer                                                                                    | ~380 MB                                                 | **S-Lab License 1.0 — non-commercial only** **[V]**                                           | **Do not use** commercially                                              |
| Super-resolution                  | Real-ESRGAN x4                                                                                | ~64 MB; ~0.5–2 s GPU per output-MP                      | BSD-3-Clause **[V]**                                                                          | **Candidate (C)** — print upscaling; SwinIR (Apache-2.0 **[V]**) heavier |
| Inpainting (background cleanup)   | LaMa                                                                                          | ~200 MB; ~0.3–1 s GPU @1024                             | Apache-2.0 **[V]**                                                                            | Optional (C), server-only                                                |
| Relighting                        | IC-Light                                                                                      | SD-based, multi-GB                                      | Apache-2.0 code **[V]**; SD model terms apply                                                 | **Not now** — heavy, generative, print-risky                             |
| Stylization                       | 3D LUT (.cube) + tone curves                                                                  | KBs; <10 ms CPU/GPU                                     | Open format                                                                                   | **Adopt (A)** — deterministic "looks" in recipes                         |
| —                                 | AnimeGANv3                                                                                    | ~10–60 MB                                               | Custom — free non-commercial; commercial needs author permission **[V]**                      | Avoid                                                                    |
| Aesthetic/crop ranking & OCR/date | Existing VLM (photo-analyst) + MediaPipe geometry; PaddleOCR-class later (Apache-2.0 **[V]**) | n/a; 10–100 MB                                          | already in stack                                                                              | Extend, don't add                                                        |

**Skin smoothing/blemish removal**: classical frequency-separation-style ops via sharp (blur + blend in the recipe graph) give a "soft skin" preset; learned blemish removal at Retouch4me/PixCake grade is not our game.

---

## 5. Recommended architecture & phased roadmap

AlbumForge already has the right bones: immutable originals, JSONB **edit recipes**, content-hash **AI caching** (`ai_analyses.input_hash` keyed by prompt version + model), an opt-in VLM gateway, and sharp. Extend, don't re-architect:

**Phase A — CPU + browser GPU (no new infra).**

- Keep sharp as the derivative engine; move heavy batch derivative generation off the request path into a small queue (in-process or a Postgres `FOR UPDATE SKIP LOCKED` job table) shaped like the future GPU worker.
- Extend recipes (crop/rotate Phase 3) with **LUT + tone ops**; bake in fixed order at export with pinned sharp/libvips versions for reproducible print output.
- Browser: `onnxruntime-web` (WebGPU EP, WASM fallback) + MediaPipe face landmarks for **face-aware crop overlays**; no bytes leave the deployment; degrade where WebGPU is absent (Safari today **[V]**).

**Phase B — optional GPU worker (only if batch volume demands).** Separate container: `onnxruntime-gpu` (CUDA 12.8/13 **[V]**), NVIDIA Container Toolkit, FP16 models (MODNet, face landmarker, optional BiRefNet) on the same job table; idempotent tasks keyed by asset checksum + model version (mirror `ai_analyses`); cached results reused by the compositor. Triggers: "analyze whole import", "cull suggestions", "matting for cover page". A CPU fallback path must exist.

**Phase C — opt-in AI enhance plugin (later, evidence-gated).** GFPGAN/Real-ESRGAN "restore & upscale" as a **per-image, human-approved** step feeding high-DPI print export; outputs become new derived assets; record model+version in provenance.

**Priority:** build **one-click automatic enhancement** (scene/look, face-aware crop, conservative face detail). Defer the manual generative suite (fill/makeup/reshape/sky) to a later, opt-in advanced module; do not make it Phase 3 work. Avoid custom model training, cloud GPU fleets, Maxine integrations and a separate desktop app. For broadcast-grade manual retouching, export to a dedicated tool rather than competing.

**Privacy & retention:** all AI local by default; the VLM remains the only opt-in egress; derived AI assets inherit existing storage lifecycle.

**Cost model [E]:** Phase A ≈ 1–2 engineer-weeks, zero infra delta. Phase B ≈ 2–4 engineer-weeks + a GPU-capable host (hardware below, or ~$0.5–1/hr for a rented T4/A10 if ever cloud-hosted); weights ~1–2 GB disk. Phase C gated on demand evidence.

---

## 6. Hardware sizing examples (all throughput figures are **[E]**)

| Deployment                            | Assumption              | Rough throughput                                                                       | Fit                                                 |
| ------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------- |
| CPU-only, 6–8 vCPU                    | sharp; MediaPipe on CPU | 0.3–1 s per 24 MP derivative; ~1–3 s/image AI-prep; 10 k import ≈ 2–4 h batch          | **Phase A default**; adequate for most self-hosters |
| RTX 4060 8 GB (~$300)                 | FP16, single worker     | Face/landmark/matte ~15–30 img/s @512–1024 px; GFPGAN/Real-ESRGAN ~1–3 s per output-MP | Phase B entry; small studios                        |
| RTX 4070 12 GB (~$550)                | FP16, 1–2 workers       | ~2× the 4060; headroom for BiRefNet/LaMa                                               | Phase B sweet spot                                  |
| RTX 4090 24 GB (~$1,600+)             | Batch super-res         | ~4–5× the 4060; only for heavy Phase C batches                                         | Overkill initially                                  |
| Apple M2/M3/M4 Pro (18–36 GB unified) | ORT CoreML EP / MPS     | ~⅓–½ of mid-RTX for small models                                                       | Attractive self-host profile                        |
| Cloud GPU (T4/A10)                    | metered                 | fine for burst culling; conflicts with local-first privacy                             | Deprioritize                                        |

VRAM rule of thumb **[E]**: ≤4 GB for Phase B's model set, ≤8 GB if Phase C runs concurrently — consistent with the 6–8 GB floors in Topaz Photo AI and 美图云修 Pro requirements **[V]**.

**Risks:** license traps (CodeFormer non-commercial; CelebAMask-HQ weights; AnimeGANv3 custom; RVM GPL-3.0 — all **[V]**); CUDA/cuDNN version churn in ORT **[V]** — pin exact versions; WebGPU gaps (Safari) — keep WASM fallback **[V]**; VRAM contention — serialize heavy jobs; nondeterminism in print output — keep AI out of the deterministic export path unless human-approved; scope creep toward a retouch suite — the category's economics are a strategic trap.

---

## 7. References (accessed 2026-12-01)

**PixCake [V]:**

1. Official site/engine/pricing/billing/workflow pages: <https://www.pixcakeai.com/> · <https://www.pixcakeai.com/payment> · <https://www.pixcakeai.com/guide/226838> · <https://www.pixcakeai.com/guide/32557/> · <https://www.pixcakeai.com/guide/8YEKwsjJg7> · <https://www.pixcakes.com/> · App Store: <https://apps.apple.com/cn/app/id6743614900>
2. 方糖引擎 launch claims (2023): <https://news.qq.com/rain/a/20230818A05PN900> · Intel Panther Lake benchmark (2026-03): <http://cn.chinadaily.com.cn/a/202603/17/WS69b8fa45a310942cc49a396e.html> · "semi-cloud" **[E, unverified]**: <https://www.zhirenai.com/ai-tools/1893>

**Comparables [V]:** 3. 美图云修: <https://yunxiu.meitu.com/home/> · hands-on: <https://www.ifanr.com/1622188> · Evoto: <https://www.digitalcameraworld.com/tech/software/evoto-ai-review> · <https://www.evoto.ai/payment> 4. Imagen: <https://imagen-ai.com/pricing/> · Retouch4me: <https://retouch4.me/pricing> · <https://retouch4.me/products/retouch-plugins> · <https://retouch4.me/dodgeburn> 5. Topaz Photo AI: <https://docs.topazlabs.com/topaz-photo/system-requirements> · ON1 vs Luminar **[V, vendor-authored]**: <https://www.on1.com/on1-vs-luminar/>

**Stacks & models [V]:** 6. ONNX Runtime CUDA EP: <https://onnxruntime.ai/docs/execution-providers/CUDA-ExecutionProvider.html> · ORT Web WebGPU: <https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html> 7. Licenses via GitHub API/raw files (2026-12-01, github.com): MODNet Apache-2.0 (`ZHKKKe/MODNet`) · RobustVideoMatting GPL-3.0 (`PeterL1n/RobustVideoMatting`) · BiRefNet MIT (`ZhengPeng7/BiRefNet`) · GFPGAN Apache-2.0 + exclusions (`TencentARC/GFPGAN`, LICENSE) · CodeFormer S-Lab non-commercial (`sczhou/CodeFormer`, LICENSE) · Real-ESRGAN BSD-3 (`xinntao/Real-ESRGAN`) · SwinIR Apache-2.0 (`JingyunLiang/SwinIR`) · IC-Light Apache-2.0 (`lllyasviel/IC-Light`) · AnimeGANv3 custom, commercial by permission (README) · face-parsing MIT (`zllrunning/face-parsing.PyTorch`), weights trained on non-commercial CelebAMask-HQ (`switchablenorms/CelebAMask-HQ`) · PaddleSeg Apache-2.0 · LaMa Apache-2.0 (`advimman/lama`) · MediaPipe Apache-2.0 (`google-ai-edge/mediapipe`) 8. Maxine SDK repos pulled/Windows-only (2025): <https://forums.developer.nvidia.com/t/obs-streamfx-maxine-ar-afx-vfx-sdks-for-linux/324484>

**Estimated [E]:** all model sizes/latencies/throughputs in §4/§6; sharp timings; GPU prices; Apple Silicon throughput.
