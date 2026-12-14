#!/bin/bash
set -euo pipefail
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
npm run build
runuser -u zetavnc -- env -u DATABASE_URL npm run db
systemctl restart zetavnc
deployment/scripts/health-check.sh
echo "Update ZetaVNC selesai. Saldo dan sesi gratis tersedia setelah halaman dimuat ulang."
