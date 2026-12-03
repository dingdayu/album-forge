#!/bin/sh
# AlbumForge Studio container entrypoint.
#
# Runs as root only long enough to make the storage volume writable by the
# unprivileged nextjs user, then drops privileges for migrations and the server.
# Docker volumes are frequently created root:root, so without this step the app
# would fail to write uploaded/rendered files.
set -eu

APP_USER="nextjs"
APP_GROUP="nodejs"
APP_UID="1001"
STORAGE_ROOT="${STORAGE_LOCAL_ROOT:-/data/storage}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$STORAGE_ROOT"

  # Only chown recursively when the volume root is not already ours; this keeps
  # restarts fast on large photo libraries.
  current_uid="$(stat -c '%u' "$STORAGE_ROOT" 2>/dev/null || echo 0)"
  if [ "$current_uid" != "$APP_UID" ]; then
    chown -R "$APP_USER:$APP_GROUP" "$STORAGE_ROOT"
  fi
fi

echo "Applying database migrations..."
if [ "$(id -u)" = "0" ]; then
  su-exec "$APP_USER:$APP_GROUP" node scripts/migrate.mjs
else
  node scripts/migrate.mjs
fi

echo "Starting AlbumForge Studio on ${HOSTNAME:-0.0.0.0}:${PORT:-3000}..."
if [ "$(id -u)" = "0" ]; then
  exec su-exec "$APP_USER:$APP_GROUP" "$@"
fi
exec "$@"
