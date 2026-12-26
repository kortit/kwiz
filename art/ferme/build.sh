#!/bin/sh
# Farm Quiz: renders the meadow scenes and each animal's sheet of layers (coats, patterns, accessories, mud). Needs Python with bpy and Pillow.
# Usage: sh build.sh OUTPUT_FOLDER
set -e
cd "$(dirname "$0")"; export OUTD="$1"; mkdir -p "$OUTD"
for m in vide home reveal; do python troupeau.py $m "$OUTD/$m.png" 1520 36; done
for k in mouton vache cochon poule cheval canard; do python feuille.py home x 640 20 $k; done
python coller.py "$OUTD" 640 84 mouton vache cochon poule cheval canard
