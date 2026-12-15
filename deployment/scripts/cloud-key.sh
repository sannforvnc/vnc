#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ -f .env && ! -L .env ]] || exit 1
exec 8<.env
flock -x 8
if ! grep -Eq '^[[:space:]]*(export[[:space:]]+)?VPS_SECRET_KEY[[:space:]]*=' .env; then
  key=$(openssl rand -base64 32)
  printf '\nVPS_SECRET_KEY=%s\n' "$key" >> .env
fi
