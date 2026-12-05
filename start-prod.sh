#!/usr/bin/env bash

# CANYON RUSH — Next.js Standalone + Multiplayer Service
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v node >/dev/null 2>&1 || ! node -e 'require("node:sqlite")' >/dev/null 2>&1; then
  echo "Node.js 22.16+ with SQLite is required." >&2
  exit 1
fi
if ! command -v bun >/dev/null 2>&1; then
  echo "Bun is required. Install Bun before starting Canyon Rush." >&2
  exit 1
fi
if [ ! -f .next/standalone/server.js ]; then
  echo "Production build missing. Run bun install and bun run build first." >&2
  exit 1
fi
if [ ! -d mini-services/racing-service/node_modules ]; then
  echo "Install multiplayer dependencies first: (cd mini-services/racing-service && bun install --frozen-lockfile)" >&2
  exit 1
fi

# Keep web and racing ports separate. Do not inherit the machine's HOSTNAME
# as Next.js's bind address; WEB_HOST explicitly controls that address.
WEB_PORT="${PORT:-3000}"
WEB_HOST="${WEB_HOST:-127.0.0.1}"
RACING_PORT="${RACING_PORT:-3003}"
RACING_HOST="${RACING_HOST:-127.0.0.1}"
for service_port in "$WEB_PORT" "$RACING_PORT"; do
  if [[ ! "$service_port" =~ ^[0-9]{1,5}$ ]] || ((10#$service_port < 1 || 10#$service_port > 65535)); then
    echo "PORT and RACING_PORT must be integers from 1 to 65535." >&2
    exit 1
  fi
done
if ((10#$WEB_PORT == 10#$RACING_PORT)); then
  echo "PORT and RACING_PORT must use different ports." >&2
  exit 1
fi

SERVICE_PIDS=()
cleanup() {
  trap - EXIT INT TERM
  if ((${#SERVICE_PIDS[@]})); then
    kill "${SERVICE_PIDS[@]}" 2>/dev/null || true
    wait "${SERVICE_PIDS[@]}" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# exec makes the tracked PIDs the services themselves so both receive shutdown.
(cd mini-services/racing-service && exec env NODE_ENV=production RACING_PORT="$RACING_PORT" RACING_HOST="$RACING_HOST" bun index.ts) &
SERVICE_PIDS+=("$!")
(NODE_ENV=production PORT="$WEB_PORT" HOSTNAME="$WEB_HOST" exec node --env-file-if-exists=.env .next/standalone/server.js) &
SERVICE_PIDS+=("$!")

echo "Started Canyon Rush processes: web $WEB_HOST:$WEB_PORT, multiplayer $RACING_HOST:$RACING_PORT."
echo "Use Nginx or Caddy to serve the game and /socket.io/ on one HTTPS origin."

# If either process exits, stop the other and preserve the failure status.
wait -n "${SERVICE_PIDS[@]}"
