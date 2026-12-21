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
      ZETA_WORKERS|WEB_HOST|FINTAR_API_KEY|FINTAR_WEBHOOK_SECRET_TEST) [[ -n ${!key:-} ]] || export "$key=$value" ;;
    esac
  done < /etc/zeta-rust/site.env
fi
python3 scripts/vps_checks.py
