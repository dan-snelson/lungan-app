#!/bin/zsh
# Makes the smaller copies of the store screenshots that the pages load, as Mezmorize's site does.
# Reads   screenshots/mac|iphone|ipad/<name>.png   (written by the Lungan repository's
#           scripts/make-screenshots.sh and scripts/make-screenshots-ios.sh)
#         screenshots/header/header-3840x1646.png  (written by Lungan's scripts/make-header-asset.swift)
# Writes  screenshots/web/mac|iphone|ipad/<name>.png and screenshots/web/header/header-1200x514.png
# Sizes   Mac 1200x750, iPhone 460x1000, iPad 1000x750, header 1200x514 (plans/public-site.md, Screenshots).
# It never changes the store PNGs. Every copy is made and checked in a temporary folder first, and the
# copies go into screenshots/web/ only when all of them pass, so a failed run leaves screenshots/web/ as it was.
# Usage: scripts/make-web-screenshots.sh [mac] [iphone] [ipad] [header]   (no argument: all four)
# Needs macOS (sips).
set -euo pipefail

usage() { echo "Usage: ${ZSH_ARGZERO} [mac] [iphone] [ipad] [header]" >&2; exit 2; }

platforms=()
while (( $# )); do
  case "$1" in
    mac|iphone|ipad|header) (( ${platforms[(Ie)$1]} )) || platforms+=("$1"); shift ;;
    -h|--help) usage ;;
    *) echo "Unknown argument: $1 (supported: mac iphone ipad header)" >&2; exit 2 ;;
  esac
done
(( ${#platforms} )) || platforms=(mac iphone ipad header)

command -v sips > /dev/null || { echo "sips is required (macOS)." >&2; exit 1; }

SITE="${0:A:h:h}"
SHOTS="$SITE/screenshots"

# For each platform: the store names (the Lungan scripts' names lists), the store sizes the source may
# have, and the web size, as width x height.
names_for() {
  case "$1" in
    mac) print -r -- 01-library 02-library-list 03-preview-format 04-spoken 05-text 06-timed-scroll \
           07-follow-my-voice 08-help 01-library-dark 03-preview-format-dark ;;
    iphone) print -r -- 01-library 02-preview 03-text 04-block-page 05-timed-scroll 06-follow-my-voice \
              07-library-dark ;;
    ipad) print -r -- 01-library 02-preview 03-text 04-timed-scroll 05-follow-my-voice 06-library-dark ;;
    header) print -r -- header-3840x1646 ;;
  esac
}
# make-screenshots.sh writes 1440x900, or 2560x1600 with --full. Both are 16:10.
sources_for() {
  case "$1" in
    mac) print -r -- 1440x900 2560x1600 ;;
    iphone) print -r -- 1206x2622 ;;
    ipad) print -r -- 2752x2064 ;;
    header) print -r -- 3840x1646 ;;
  esac
}
web_size_for() {
  case "$1" in
    mac) print -r -- 1200x750 ;;
    iphone) print -r -- 460x1000 ;;
    ipad) print -r -- 1000x750 ;;
    header) print -r -- 1200x514 ;;
  esac
}
web_name_for() {
  if [[ "$1" == header ]]; then print -r -- header-1200x514; else print -r -- "$2"; fi
}

pixel_size() { sips -g pixelWidth -g pixelHeight "$1" | awk '/pixelWidth/ {w=$2} /pixelHeight/ {h=$2} END {print w "x" h}'; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

bad=0
staged=()   # "<platform>/<file>" for every staged copy
for platform in $platforms; do
  mkdir -p "$TMP/$platform"
  sources=(${=$(sources_for $platform)})
  web="$(web_size_for $platform)"
  web_w="${web%x*}"; web_h="${web#*x}"
  for name in ${=$(names_for $platform)}; do
    src="$SHOTS/$platform/$name.png"
    if [[ ! -f "$src" ]]; then
      echo "  missing: screenshots/$platform/$name.png" >&2
      bad=1
      continue
    fi
    size="$(pixel_size "$src")"
    # Only a source of the expected shape is resized, so -z never squashes a wrong capture.
    if (( ! ${sources[(Ie)$size]} )); then
      echo "  screenshots/$platform/$name.png is $size, expected ${(j: or :)sources}" >&2
      bad=1
      continue
    fi
    out_name="$(web_name_for $platform $name).png"
    dest="$TMP/$platform/$out_name"
    # -z takes height, then width. The sources have the web size's shape, so this only scales
    # (the iPhone and header sizes are the nearest whole pixels to it).
    sips -z "$web_h" "$web_w" "$src" --out "$dest" > /dev/null
    got="$(pixel_size "$dest")"
    if [[ "$got" != "$web" ]]; then
      echo "  web/$platform/$out_name came out $got, expected $web" >&2
      bad=1
      continue
    fi
    echo "  web/$platform/$out_name  $got"
    staged+=("$platform/$out_name")
  done
done

if (( bad )); then
  echo "Some screenshots are missing or the wrong size. Nothing was written to $SHOTS/web." >&2
  exit 1
fi

for item in $staged; do
  mkdir -p "$SHOTS/web/${item:h}"
  cp "$TMP/$item" "$SHOTS/web/$item"
done
echo "Wrote ${#staged} web screenshots to $SHOTS/web."
