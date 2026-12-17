#!/bin/bash
set -euo pipefail
umask 022
trap 'echo "Update gagal pada baris $LINENO. Periksa log dan backup sebelum mencoba lagi." >&2' ERR
[[ $EUID -eq 0 ]] || { echo 'Jalankan dengan sudo.' >&2; exit 1; }
cd "$(dirname "$0")/../.."
[[ -f .env ]] || { echo '.env instalasi tidak ditemukan.' >&2; exit 1; }
# The package installer uses the local zetavnc database. For custom connections,
# refuse the upgrade rather than backing up a different database.
if grep -Eq '^[[:blank:]]*(export[[:blank:]]+)?(DATABASE_URL|PGDATABASE|PGHOST|PGPORT|PGUSER)[[:blank:]]*=' .env; then
  echo 'Database khusus terdeteksi. Buat backup dan jalankan migrasi secara manual.' >&2
  exit 1
fi
runuser -u zetavnc -- env PGDATABASE=zetavnc PGHOST=/var/run/postgresql PGUSER=zetavnc deployment/scripts/backup.sh
npm ci
if grep -q '^VITE_FIREBASE_PROJECT_ID=' .env; then
  source deployment/scripts/portal-common.sh
  values=$(node deployment/scripts/portal-config.mjs export)
  while IFS= read -r pair; do export "$pair"; done <<<"$values"
  build_portal
else
  npm run build
fi
bash deployment/scripts/emulator.sh
runuser -u zetavnc -- env -u DATABASE_URL npm run db
runuser -u zetavnc -- env -u DATABASE_URL npm run seed:starter
vpn_ok=1
if [[ ${1:-} == --update-vpn ]]; then
  if ! bash deployment/scripts/vpn.sh --non-interactive; then
    vpn_ok=0
    echo 'VPN belum siap; melanjutkan pembaruan portal web.' >&2
  fi
fi
bash deployment/scripts/setup-egress.sh
if [[ ${1:-} == --update-vnc-public ]]; then bash deployment/scripts/vnc-public.sh; fi
systemctl restart zetavnc
deployment/scripts/health-check.sh
bash deployment/scripts/publish-worker-release.sh
echo "Update ZetaVNC selesai. Muat ulang portal untuk melihat perubahan."
[[ $vpn_ok -eq 1 ]] || exit 1
