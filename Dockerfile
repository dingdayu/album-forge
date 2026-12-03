# syntax=docker/dockerfile:1.7

# AlbumForge Studio — single Node process serving the Next.js App Router UI and
# /api/v1. Built with Next's standalone output, so the runtime image only needs
# the traced server bundle plus production dependencies for migrations.

ARG NODE_VERSION=24

# ---------------------------------------------------------------------------
# deps: full dependency tree (including dev) for lint-free, type-checked builds
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app

# This environment's npm omits dev dependencies by default; --include=dev is
# required or `next build` loses TypeScript/Astryx build-time packages.
COPY package.json package-lock.json ./
RUN npm ci --include=dev

# ---------------------------------------------------------------------------
# builder: compile the Next.js standalone bundle
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS builder
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# public/ ships the favicon; mkdir keeps the COPY below valid if a checkout
# has no public assets yet.
RUN mkdir -p public

RUN npm run build

# ---------------------------------------------------------------------------
# prod-deps: runtime dependencies only (pg + drizzle-orm are needed by
# scripts/migrate.mjs; sharp's platform binaries live in optional deps)
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --include=optional

# ---------------------------------------------------------------------------
# runner: minimal runtime image, non-root, with a root-only bootstrap step
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# su-exec lets the entrypoint prepare /data/storage as root, then drop to nextjs.
# fontconfig + DejaVu are required for server-side caption rasterisation.
RUN apk add --no-cache su-exec fontconfig ttf-dejavu \
 && addgroup -S -g 1001 nodejs \
 && adduser -S -D -H -u 1001 -G nodejs nextjs

# Bundled OFL fonts: Smiley Sans (titles), Ma Shan Zheng (brush captions),
# LXGW WenKai (Kai fallback).
# Licences are copied alongside the fonts so redistribution stays OFL-compliant.
COPY --from=builder /app/public/fonts /usr/share/fonts/albumforge
RUN fc-cache -f

# Standalone bundle already contains server.js and a traced node_modules subset.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Full production dependency tree (migrations need pg + drizzle-orm).
COPY --from=prod-deps --chown=nextjs:nodejs /app/node_modules ./node_modules

# License and third-party notices are part of the distributed image.
COPY LICENSE THIRD-PARTY-NOTICES.md /usr/share/doc/albumforge/
COPY licenses/GPL-3.0.txt /usr/share/doc/albumforge/

# Migrations and their runner are not part of the standalone trace.
COPY --from=builder --chown=nextjs:nodejs /app/drizzle ./drizzle
RUN mkdir -p /app/scripts && chown nextjs:nodejs /app/scripts
COPY --from=builder --chown=nextjs:nodejs /app/scripts/migrate.mjs ./scripts/migrate.mjs

COPY --chmod=0755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh

# /data/storage is expected to be a volume; create it now so a plain
# `docker run` (no volume) still works. The entrypoint fixes ownership when the
# volume is mounted root-owned.
RUN mkdir -p /data/storage && chown -R nextjs:nodejs /data

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health/live').then((res) => { if (!res.ok) process.exit(1); }).catch(() => process.exit(1));"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "server.js"]
