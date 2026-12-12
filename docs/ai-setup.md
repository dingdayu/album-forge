# AI / VLM Setup

AlbumForge talks to a **vision-language model (VLM)** through an
OpenAI-compatible endpoint. The intended self-hosted gateway is **LiteLLM**
(`http://<host>:4000/v1`), but any OpenAI-compatible server works. The model is
used only when an analysis is explicitly requested; photo bytes stay inside the
deployment unless `AI_BASE_URL` is configured.

The integration is built from two layers:

| Layer         | Package                              | Role                                                                     |
| ------------- | ------------------------------------ | ------------------------------------------------------------------------ |
| Model access  | `ai` 7 + `@ai-sdk/openai-compatible` | OpenAI-compatible provider, text generation, structured output plumbing  |
| Agent runtime | `@mastra/core` 1.86                  | `photo-analyst` agent, multimodal messages, structured `response.object` |
| Contract      | Zod (`src/lib/ai/schemas.ts`)        | Validates subject boxes, crop geometry, confidence, and reason           |
| Cache         | `ai_analyses` table                  | Reuses results by asset checksum + prompt version + model                |

Current endpoints:

| Endpoint                           | Purpose                                                            |
| ---------------------------------- | ------------------------------------------------------------------ |
| `GET /api/v1/ai/status`            | Safe configuration summary (no key, no prompts)                    |
| `POST /api/v1/ai/test`             | Sends a tiny text prompt to verify gateway/model connectivity      |
| `POST /api/v1/assets/<id>/analyze` | Vision analysis; returns structured subjects + crop recommendation |

## What to provide (non-secret checklist)

Fill this in before enabling AI. Do **not** paste the API key into chat; put it
in `.env`/your secret manager.

- [ ] **Gateway base URL** (must include the version prefix, usually `/v1`):
      `http://litellm.example.com:4000/v1`
- [ ] **Auth style**: `Authorization: Bearer <key>` (standard) or custom header.
      Extra headers required by your gateway (org/project, routing tags).
- [ ] **API key**: stored as `AI_API_KEY`; never committed.
- [ ] **Vision model ID** exactly as the gateway exposes it (LiteLLM alias):
      `AI_VISION_MODEL=...`
- [ ] **Text model ID** for the connectivity check and future captioning:
      `AI_TEXT_MODEL=...`
- [ ] Confirm the vision model reports `supports_vision: true`:
      `GET <gateway>/model_group/info`
- [ ] **Structured output support**: native `response_format: json_schema`
      (preferred) or JSON mode only. Set `AI_SUPPORTS_STRUCTURED_OUTPUTS`
      accordingly; the agent uses `jsonPromptInjection: "auto"` as a fallback.
- [ ] **Image input**: accepts `image_url` with a `data:image/jpeg;base64,...`
      URL, and the maximum image dimension/bytes the model accepts.
- [ ] **Limits**: context window, maximum output tokens, images per request,
      requests/minute, concurrent requests, request timeout.
- [ ] **Data handling**: retention, logging, and whether prompts/images leave
      the deployment. This matters for personal photo libraries.
- [ ] **Optional capabilities**: OCR, face detection/identity, caption quality,
      multi-image grouping.

## Configuration

Add to `.env` (or Compose environment):

```dotenv
AI_PROVIDER=openai-compatible
AI_BASE_URL=http://litellm.example.com:4000/v1
AI_API_KEY=<your-api-key>              # never commit
# or: LITELLM_API_KEY=...               # accepted alias
AI_VISION_MODEL=your-vision-alias
AI_TEXT_MODEL=your-text-alias
AI_TIMEOUT_SECONDS=60
AI_MAX_CONCURRENCY=4
AI_MAX_RETRIES=2
AI_SUPPORTS_STRUCTURED_OUTPUTS=true
AI_IMAGE_MAX_DIMENSION=1568
# Video candidate ranking defaults on when AI is configured; set false for local-only.
VIDEO_AI_RANKING=true
# Reserved adapter for a native video-input model (returns 501 until implemented).
VIDEO_AI_NATIVE_MODEL=
# Candidate thumbnails sent in one ranking request (2..16).
VIDEO_AI_MAX_FRAMES=8
```

Restart the app after changing these values. `GET /api/v1/ai/status` reports
`configured`, the gateway **host only**, model IDs, and whether structured
outputs are enabled.

### Configure from the web UI

`Settings → AI gateway` exposes the same values through a form. Saving writes a
single row (`ai`) to `app_settings` and applies the new configuration to the
running process immediately:

- `PUT /api/v1/ai/settings` stores base URL, models, limits and (optionally) the
  API key; an omitted/blank key keeps the saved key.
- `GET /api/v1/ai/settings` returns the public values and `hasApiKey`; it never
  returns the key.
- The stored values override the matching `AI_*` environment defaults. If a
  field is left blank, the environment value remains the fallback.
- The API key is stored in PostgreSQL plaintext for this self-hosted app. Treat
  database access as secret access; use environment-only configuration if that
  is not acceptable.
- The form applies to the current process. Multi-instance deployments should
  restart the other instances (or call the settings endpoint on each) after a
  change.

The Settings page also has a “Test saved text model” action, which calls
`POST /api/v1/ai/test` against the saved configuration.

### Verified KNY LiteLLM deployment

The LAN gateway at `http://litellm.example.com:4000/v1` was verified with:

```dotenv
AI_BASE_URL=http://litellm.example.com:4000/v1
LITELLM_API_KEY=...                    # never commit; AI_API_KEY also accepted
AI_VISION_MODEL=GLM-5.3-Flash
AI_TEXT_MODEL=GLM-5.3-Flash
AI_SUPPORTS_STRUCTURED_OUTPUTS=true
VIDEO_AI_RANKING=true
```

`GLM-5.3-Flash` responded to image inputs and produced a valid structured video
ranking (`aiRanking={model:"GLM-5.3-Flash",applied:3}`). It also advertises native
video input (MP4/MKV/MOV), but the native adapter remains a stub
(`VIDEO_AI_NATIVE_MODEL` → 501). The key is never printed; it is read from the
environment.

Video ranking is advisory and fail-open. It defaults to on when an AI gateway is
configured; set `VIDEO_AI_RANKING=false` for local-only analysis. When enabled,
analysis sends up to `VIDEO_AI_MAX_FRAMES` candidate JPEGs to the vision model; a
gateway error, timeout or invalid response leaves local scores untouched and
records `aiRanking: null`. `VIDEO_AI_NATIVE_MODEL` selects the native adapter boundary,
which currently returns `501 video_native_model_unavailable`.

### Docker Compose

When LiteLLM runs outside the Compose network, use a reachable host/IP; when it
is a Compose service, use its service DNS name (for example
`http://litellm.example.com:4000/v1`). Do not use `localhost` from inside the app
container.

## Verify

```bash
# 1. Configuration is visible and contains no secret
curl -s http://localhost:3000/api/v1/ai/status | jq

# 2. Text model connectivity
curl -s -X POST http://localhost:3000/api/v1/ai/test | jq
# → {"ok":true,"text":"OK","model":"..."}

# 3. Analyze an imported asset
curl -s -X POST http://localhost:3000/api/v1/assets/<asset-id>/analyze | jq
```

A VLM response is stored and validated against this shape:

```json
{
  "scene": "portrait",
  "recommended_look": {
    "preset": "warm",
    "exposure": 0.15,
    "contrast": 6,
    "saturation": 5,
    "temperature": 8,
    "tint": 0,
    "sharpen": 10
  },
  "face_count": 1,
  "orientation": "landscape",
  "subject_regions": [{ "type": "person", "bbox": [0.25, 0.12, 0.62, 0.88], "importance": 0.95 }],
  "crop_recommendation": {
    "x": 0.12,
    "y": 0.08,
    "width": 0.76,
    "height": 0.84,
    "aspect_ratio": 0.9
  },
  "confidence": 0.92,
  "reason": "Preserve the main subject and surrounding context."
}
```

Coordinates are normalized to the original image, top-left origin. `bbox` is
`[left, top, right, bottom]`. `scene` is one of portrait/people/landscape/nature/
city/indoor/food/pet/event/night/other. `recommended_look` is validated against
the same preset and numeric ranges as `EditRecipeV1`. Invalid or out-of-bounds
output is rejected with `502 ai_invalid_output` and is never applied. Crops and
looks remain recommendations until the user accepts them in the editor or batch
review.

## Direct gateway check (optional)

Before wiring the app, verify the model with the gateway's OpenAI-compatible
API. LiteLLM accepts the standard `image_url` content part:

```bash
curl -s http://litellm.example.com:4000/v1/chat/completions \
  -H "Authorization: Bearer $AI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "'"$AI_VISION_MODEL"'",
    "messages": [{
      "role": "user",
      "content": [
        { "type": "text", "text": "Describe this image in one sentence." },
        { "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,<BASE64>" } }
      ]
    }],
    "max_tokens": 200
  }'
```

If your gateway rejects `data:` URLs, the app's request will fail too; use a
gateway/model path that accepts base64 data URLs, or tell us the required upload
mechanism before enabling analysis.

## Troubleshooting

| Symptom                 | Likely cause                                                         |
| ----------------------- | -------------------------------------------------------------------- |
| `503 ai_not_configured` | Missing `AI_BASE_URL`, `AI_API_KEY`, or `AI_VISION_MODEL`            |
| `401` from gateway      | Wrong key or missing custom auth header                              |
| `404`                   | Base URL missing `/v1`, or model alias does not exist                |
| `502 ai_invalid_output` | Model returned JSON that failed the Zod/geometry contract            |
| Timeout                 | Model cold start or response too slow; increase `AI_TIMEOUT_SECONDS` |
| `413 image_too_large`   | Upload/pixel limit; lower `AI_IMAGE_MAX_DIMENSION` or resize source  |

## Security notes

- The API key is read only by server modules. It is never sent to the browser
  or included in `/system/info` or `/ai/status`.
- Photo analysis is opt-in per asset; uploads/imports never call the gateway.
- Video ranking defaults on when AI is configured; set `VIDEO_AI_RANKING=false`
  to keep frame analysis local. Audio is never sent to the gateway.
- Do not enable AI on a deployment where photo egress is not permitted.
- AI output is advisory and editable; it is never applied destructively.
