#!/bin/sh
set -e

# Under Compose, point a localhost DATABASE_URL at the db service (COMPOSE_DB_HOST is unset on Cloud Run).
if [ -n "${COMPOSE_DB_HOST:-}" ] && [ -n "${DATABASE_URL:-}" ]; then
  DATABASE_URL="$(printf '%s' "$DATABASE_URL" | sed -E "s/@(localhost|127\.0\.0\.1)(:[0-9]+)?\//@${COMPOSE_DB_HOST}:5432\//")"
  export DATABASE_URL
fi

exec "$@"