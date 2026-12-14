#!/usr/bin/env bash
set -euo pipefail
# Called after a healthy main deployment; never advertise a fetched but uninstalled version.
rev=$(git rev-parse HEAD)
marker=$(mktemp .git/.zetavnc-release.XXXXXX)
printf '%s\n' "$rev" > "$marker"
chmod 644 "$marker"
mv -T "$marker" .git/zetavnc-worker-release
