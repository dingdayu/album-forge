# Local developer workflow for AlbumForge Studio.
#
# PHOTOS_DIR (Docker only) is the host folder bind-mounted read-only at /photos
# in the app container. Point it at your photo library, e.g.
#   PHOTOS_DIR=/mnt/photos make up
# APP_PORT (Docker only) publishes the app on that host port (container is 3000):
#   APP_PORT=8080 make up
#
# Compose reads .env, so either export variables or copy .env.example to .env first.

COMPOSE ?= docker compose
COMPOSE_DEV ?= $(COMPOSE) -f docker-compose.yml -f docker-compose.dev.yml
NPM ?= npm

.PHONY: install dev build start lint format-check typecheck test check db-generate db-migrate up up-image down logs ps clean

install:
	$(NPM) ci --include=dev

dev:
	$(NPM) run dev

build:
	$(NPM) run build

start:
	$(NPM) run start

lint:
	$(NPM) run lint

format-check:
	$(NPM) run format:check

typecheck:
	$(NPM) run typecheck

test:
	$(NPM) run test

# Full local gate: format, lint, types, tests, production build.
check: format-check lint typecheck test build

db-generate:
	$(NPM) run db:generate

# Applies committed SQL from drizzle/ using scripts/migrate.mjs.
db-migrate:
	$(NPM) run db:migrate

# Build the app locally and start db + app. Add `--profile s3` for RustFS.
up:
	$(COMPOSE_DEV) up -d --build

# Start db + app from the published image instead of a local build.
up-image:
	$(COMPOSE) pull app
	$(COMPOSE) up -d

# Stops containers; named volumes (db_data, storage_data) are preserved.
down:
	$(COMPOSE) down --remove-orphans

logs:
	$(COMPOSE) logs -f app

ps:
	$(COMPOSE) ps

# Removes local build artifacts and stops containers. Data volumes are kept.
clean:
	rm -rf .next coverage tsconfig.tsbuildinfo
	$(COMPOSE) down --remove-orphans
