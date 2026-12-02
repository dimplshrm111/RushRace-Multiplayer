#!/usr/bin/env bash

# CANYON RUSH — Development Web Game + Multiplayer Service
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v bun >/dev/null 2>&1; then
  echo "Bun is required. Install Bun and run bun install in the root and mini-services/racing-service." >&2
  exit 1
fi
if [ ! -x node_modules/.bin/next ] || [ ! -d mini-services/racing-service/node_modules ]; then
  echo "Install dependencies first: bun install && (cd mini-services/racing-service && bun install --frozen-lockfile)" >&2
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

# The development client expects the racing service on port 3003.
(cd mini-services/racing-service && exec env RACING_PORT=3003 RACING_HOST=0.0.0.0 bun --hot index.ts) &
SERVICE_PIDS+=("$!")
(exec ./node_modules/.bin/next dev -H 0.0.0.0 -p 3000) &
SERVICE_PIDS+=("$!")

echo "Started development processes: http://localhost:3000 and multiplayer on port 3003."
echo "For mobile testing, open http://<this-computer-LAN-IP>:3000 on the same network."
echo "Press Ctrl+C to stop both services."

wait -n "${SERVICE_PIDS[@]}"
