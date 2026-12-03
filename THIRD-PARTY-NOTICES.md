# Third-party notices

AlbumForge Studio itself is licensed under **AGPL-3.0-only** (see `LICENSE`).
This file records the third-party components that are redistributed with the
application or the Docker image.

## ffmpeg / ffprobe

- Component: `ffmpeg-static` 5.3.0, containing **FFmpeg 7.0.2-static**
  (`johnvansickle.com` build).
- License: **GPL-3.0-or-later**. The full GPL-3.0 text is in
  `licenses/GPL-3.0.txt`.
- Source: https://github.com/eugeneware/ffmpeg-static and
  https://ffmpeg.org/download.html
- The binary is bundled unchanged. If you redistribute the Docker image, the
  GPL requires you to provide the corresponding source or a written offer.
  AlbumForge's public issue tracker can be used to request the corresponding
  source for the bundled build; keep this notice with the distribution.
- Operators can avoid the bundled GPL binary by setting `FFMPEG_PATH` and
  `FFPROBE_PATH` to a system/LGPL build.

## Fonts

The following unmodified fonts are distributed under **SIL Open Font
License 1.1**. Their license texts are in `public/fonts/`.

| Font                   | Use                        | Source                                                    |
| ---------------------- | -------------------------- | --------------------------------------------------------- |
| Smiley Sans / 得意黑   | contact-sheet titles       | https://github.com/atelier-anchor/smiley-sans             |
| Ma Shan Zheng / 马善政 | brush-handwriting captions | https://github.com/google/fonts/tree/main/ofl/mashanzheng |
| LXGW WenKai / 霞鹜文楷 | Kai fallback               | https://github.com/lxgw/LxgwWenKai                        |

Do not sell these fonts on their own or rename modified versions to their
reserved font names.

## Runtime dependencies

The main dependency licenses are:

| Component                                                                                           | License    |
| --------------------------------------------------------------------------------------------------- | ---------- |
| Next.js, React, React DOM                                                                           | MIT        |
| Astryx core / chocolate theme                                                                       | MIT        |
| `@aws-sdk/*`, `@mastra/core`, `ai`, `@ai-sdk/openai-compatible`, `drizzle-orm`, `sharp`             | Apache-2.0 |
| `pg`, `pino`, `zod`, `pdf-lib`, `exifr`, `@tanstack/react-query`, `@stylexjs/stylex`, `server-only` | MIT        |
| `lucide-react`                                                                                      | ISC        |
| `ffprobe-static`                                                                                    | MIT        |

PostgreSQL, RustFS and the Node/Alpine base images are separate distributions;
their own license terms apply. Review the exact image tags used by
`docker-compose.yml` and `Dockerfile` before publishing a binary image.

## Source offer

For the GPL ffmpeg component, the distributor will provide the corresponding
source on request through the project's public issue tracker for at least three
years from the date of distribution. The request should reference the
AlbumForge release tag or image digest.
