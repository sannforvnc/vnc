#!/bin/bash
set -euo pipefail
: "${1:?file dump}" "${2:?nama database baru}"
[[ $2 =~ ^[a-z][a-z0-9_]{1,50}$ ]]
source_file=$1
if [[ $1 == *.age ]]; then
 : "${BACKUP_IDENTITY_FILE:?Masukkan path identitas age di BACKUP_IDENTITY_FILE}"
 umask 077
 dir=$(mktemp -d)
 trap 'rm -f "$dir/db"; rmdir "$dir"' EXIT
 source_file="$dir/db"
 age -d -i "$BACKUP_IDENTITY_FILE" -o "$source_file" "$1"
fi
pg_restore --list "$source_file" >/dev/null
createdb "$2"
pg_restore --single-transaction --no-owner --no-privileges --dbname="$2" "$source_file"
