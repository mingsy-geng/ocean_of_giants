#!/usr/bin/env bash
# The Linux entry point: starts the game with the web view settings that avoid a blank window on some graphics
# stacks (WebKitGTK's DMA-BUF renderer). Set WEBKIT_DISABLE_DMABUF_RENDERER=0 to turn the workaround off.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export WEBKIT_DISABLE_DMABUF_RENDERER="${WEBKIT_DISABLE_DMABUF_RENDERER:-1}"
exec "$here/OceanOfGiants.bin" "$@"
