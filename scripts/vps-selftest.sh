#!/bin/bash
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
umask 077
log=$(mktemp /var/tmp/zeta-selftest.XXXXXXXX)
echo "Log: $log"
exec > >(tee "$log") 2>&1
if [[ -f /etc/zeta-rust/site.env ]]; then
  while IFS='=' read -r key value; do
    case "$key" in
      ZETA_DB_ROLE|ZETA_EXISTING_DB|PGDATABASE|TELEGRAM_BOT_TOKEN|TELEGRAM_CHAT_ID|FINTAR_WEBHOOK_SECRET|ZETA_WORKERS|WEB_HOST|FINTAR_API_KEY|FINTAR_WEBHOOK_SECRET_TEST) export "$key=$value" ;;
    esac
  done < /etc/zeta-rust/site.env
fi
if ! python3 scripts/vps_checks.py; then
  python3 scripts/ops.py failed || true
  echo "Gerbang gagal. Perbaiki item FAIL lalu ulangi update."
  exit 1
fi
