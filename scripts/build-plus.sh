#!/bin/bash
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL --retry 2 -H 'Accept: application/octet-stream' https://api.github.com/repos/TASEmulators/freej2me-plus/releases/assets/911442479 -o "$work/plus.zip"
echo "838de09b6ec21adf5aea94f45d99fd45c21a61b3b017e3e514768fb3d502ef2f  $work/plus.zip" | sha256sum -c -
unzip -p "$work/plus.zip" freej2me_plus.jar > "$work/freej2me.jar"
cp deployment/{Dockerfile,run.sh,.dockerignore} "$work/"
docker build -t zetavnc-plus "$work"
