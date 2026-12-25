#!/bin/bash
# snap.sh <name> <width> <height> [profile]: photograph the local drawing <name>.html as <name>.png at double size
cd "$(dirname "$0")" || exit 1
W="$(pwd -W)"
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --virtual-time-budget=3000 --force-device-scale-factor=2 --user-data-dir="$W/${4:-prof}" --window-size=$2,$3 --screenshot="$W/$1.png" "file:///$W/$1.html" 2>&1 | tail -1
