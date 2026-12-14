#!/bin/bash
set -euo pipefail
: "${1:?file dump}" "${2:?nama database baru}"
[[ $2 =~ ^[a-z][a-z0-9_]{1,50}$ ]]
pg_restore --list "$1" >/dev/null
createdb "$2"
pg_restore --single-transaction --no-owner --no-privileges --dbname="$2" "$1"
