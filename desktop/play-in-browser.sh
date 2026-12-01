#!/usr/bin/env bash
# Plays the game in your web browser: serves it on a local port and opens the page. Ctrl+C stops it.
#   ./play-in-browser.sh [port]
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
port="${1:-47312}"
"$here/OceanOfGiants.bin" --mode=cloud --port="$port" &
pid=$!
trap 'kill $pid 2>/dev/null' EXIT INT TERM
for _ in $(seq 30); do curl -sf "http://127.0.0.1:$port/" -o /dev/null && break; sleep 1; done
echo "Open http://127.0.0.1:$port/ if your browser does not start. Ctrl+C to stop."
xdg-open "http://127.0.0.1:$port/" >/dev/null 2>&1 || true
wait $pid
