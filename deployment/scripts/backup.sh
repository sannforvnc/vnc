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
recipient=${BACKUP_RECIPIENT_FILE:-/etc/zetavnc/backup.agepub}
if [[ -e $recipient || -n ${BACKUP_RECIPIENT_FILE:-} ]]; then
 trap 'rm -f "$file.tmp" "$file.age.tmp"' EXIT
 age -R "$recipient" -o "$file.age.tmp" "$file.tmp"
 mv "$file.age.tmp" "$file.age"
 rm -f "$file.tmp"
 trap - EXIT
 file="$file.age"
else
 mv "$file.tmp" "$file"
fi
echo "$file"
if [[ ${RETENTION_DAYS:-} =~ ^[1-9][0-9]*$ ]]; then
 find "$dir" -maxdepth 1 \( -name 'zetavnc-*.dump' -o -name 'zetavnc-*.dump.age' \) -type f -mtime "+$RETENTION_DAYS" -delete
fi
