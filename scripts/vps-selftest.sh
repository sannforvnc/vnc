#!/bin/bash
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
umask 077
log=$(mktemp /var/tmp/zeta-selftest.XXXXXXXX)
echo "Log: $log"
exec > >(tee "$log") 2>&1
if [[ -f /etc/zeta-rust/site.env ]]; then
  set -a
  source /etc/zeta-rust/site.env
  set +a
fi
python3 scripts/vps_checks.py
