#!/bin/bash
set -euo pipefail
if ! grep -Eq '^[[:space:]]*(export[[:space:]]+)?VPS_SECRET_KEY[[:space:]]*=' .env; then
  key=$(openssl rand -base64 32)
  printf '\nVPS_SECRET_KEY=%s\n' "$key" >> .env
fi
