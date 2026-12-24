#!/usr/bin/env bash
# Renders the room and writes the pictures of the site. Needs Python with bpy and pillow. Usage: bash art/tournee/build.sh [python]
set -euo pipefail
cd "$(dirname "$0")"
PY=${1:-python} TMP=$(mktemp -d) OUT=../../apps/web/public/img
trap 'rm -rf "$TMP"' EXIT
render() { "$PY" pieces.py "$1" "$TMP/$1.png" "$2" 64 > /dev/null 2>&1; "$PY" -c "from PIL import Image; import sys; Image.open(sys.argv[1]).save(sys.argv[2], quality=$3, method=6)" "$TMP/$1.png" "$OUT/$1.webp"; echo "$1"; }
render lamp-on 480 88; render lamp-off 480 88
for i in 0 1 2 3; do render "glass$i" 320 86; render "glass$i-empty" 320 86; done
render tap 640 88; render cup 420 88; render candle 420 84
render wall 1920 80; render bottles 2560 82; render counter 2560 82
