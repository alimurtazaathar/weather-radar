#!/bin/sh
# Fails if a server-only value from .env, or its name, is in the built frontend.
set -eu
cd "$(dirname "$0")/.."

for name in TOMTOM_API_KEY DATABASE_URL DB_PASSWORD; do
  value=$(set -a; [ ! -f .env ] || . ./.env; printenv "$name" || true)
  for text in "$name" "$value"; do
    [ -n "$text" ] || continue
    if grep -rqF -e "$text" frontend/dist; then
      echo "$name found in frontend/dist" >&2
      exit 1
    fi
  done
done
echo "No server secrets in frontend/dist"
