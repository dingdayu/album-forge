# Bundled fonts

These files are bundled with AlbumForge Studio and installed into the Docker
runner image so browser preview and server-side print rasterisation can use the
same families.

| File                      | Family                 | Use                                  | Version              | Source                                                    | Licence     |
| ------------------------- | ---------------------- | ------------------------------------ | -------------------- | --------------------------------------------------------- | ----------- |
| `SmileySans-Oblique.ttf`  | Smiley Sans / 得意黑   | Contact-sheet title                  | v2.0.1               | https://github.com/atelier-anchor/smiley-sans             | SIL OFL 1.1 |
| `MaShanZheng-Regular.ttf` | Ma Shan Zheng / 马善政 | Brush-handwriting timestamp captions | Google Fonts current | https://github.com/google/fonts/tree/main/ofl/mashanzheng | SIL OFL 1.1 |
| `LXGWWenKai-Regular.ttf`  | LXGW WenKai / 霞鹜文楷 | Readable Kai fallback for captions   | v1.530               | https://github.com/lxgw/LxgwWenKai                        | SIL OFL 1.1 |

The licence texts are `LICENSE-SmileySans.txt`, `LICENSE-MaShanZheng.txt` and
`LICENSE-LXGWWenKai.txt` in this directory. All fonts are unmodified upstream releases. Their reserved
font names are not changed.

Redistribution notes:

- Do not sell any of these fonts on its own.
- Keep the licence text with the font files.
- Do not rename a modified version to the reserved names.

The Dockerfile copies this directory to `/usr/share/fonts/albumforge` and runs
`fc-cache -f`. `src/app/fonts.css` exposes the same files to the browser.
