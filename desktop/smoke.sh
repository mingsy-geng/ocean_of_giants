#!/usr/bin/env bash
# Smoke test of a desktop build: start it, then fetch the game's page and its core content pack from its server.
#   bash desktop/smoke.sh <binary> [cloud|window] [port]
# cloud (the default) serves without a window, on any machine; window opens the game as a player would (needs a
# display) and leaves it running for a screenshot: the caller stops it (its pid: $TMPDIR/oog-smoke-<port>.pid).
set -euo pipefail
bin="$1"
mode="${2:-cloud}"
port="${3:-47312}"
log="$(mktemp)"

if [ "$mode" = cloud ]; then
  "$bin" --mode=cloud --port="$port" </dev/null >"$log" 2>&1 &
else
  "$bin" --port="$port" </dev/null >"$log" 2>&1 &
fi
pid=$!
[ "$mode" = cloud ] && trap 'kill $pid 2>/dev/null || true' EXIT

url="http://127.0.0.1:$port"
for _ in $(seq 60); do
  curl -sf "$url/" -o /dev/null && break
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "smoke: $bin exited before serving" >&2
    cat "$log" >&2
    exit 1
  fi
  sleep 1
done
page="$(curl -sf "$url/" || true)"
grep -q '<title>Ocean of Giants' <<<"$page" || { echo "smoke: no game page at $url/" >&2 && exit 1; }
pack="$(curl -sf "$url/data/core/pack.json" || true)"
grep -q '"id": "core"' <<<"$pack" || { echo "smoke: no core pack at $url/" >&2 && exit 1; }
[ "$mode" = cloud ] || echo "$pid" >"${TMPDIR:-/tmp}/oog-smoke-$port.pid"
echo "smoke: $bin ($mode) serves the game at $url/"
