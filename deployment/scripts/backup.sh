#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
dir=${BACKUP_DIR:-storage/backups}
mkdir -p "$dir"
file="$dir/zetavnc-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
trap 'rm -f "$file.tmp"' EXIT
pg_dump -Fc --no-owner --file="$file.tmp" "${PGDATABASE:-zetavnc}"
pg_restore --list "$file.tmp" >/dev/null
mv "$file.tmp" "$file"
echo "$file"
if [[ ${RETENTION_DAYS:-} =~ ^[1-9][0-9]*$ ]]; then
 find "$dir" -maxdepth 1 -name 'zetavnc-*.dump' -type f -mtime "+$RETENTION_DAYS" -delete
fi
