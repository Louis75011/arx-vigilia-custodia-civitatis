#!/usr/bin/env bash
# Converts the captures (outils/captures.mjs) into the portal pictures: 1280x720, 480x270, vignette 640x360.
# Order = order of the Présentation sheet (captions in portail_jeux/img/photos.js).
cd "$(dirname "$0")/.." || exit 1
src="outils/_captures"
dst="${1:-$HOME/Projets/jeux/portail_jeux/img/arx-vigilia-custodia-civitatis}"
mkdir -p "$dst"
order=(5-mission-entrepot 4-mission-tisserands 6-mission-presbytere 1-titre 2-garde 3-briefing 7-synthese 8-confiance 9-pause)
for i in 0 1 2 3 4 5 6 7 8; do
  n=$((i + 1))
  convert "$src/${order[$i]}.jpg" -resize 1280x720! -quality 82 "$dst/$n.jpg"
  convert "$src/${order[$i]}.jpg" -resize 480x270! -quality 80 "$dst/v$n.jpg"
done
convert "$src/5-mission-entrepot.jpg" -resize 640x360! -quality 82 "$dst/vignette.jpg"
ls "$dst" | wc -l
