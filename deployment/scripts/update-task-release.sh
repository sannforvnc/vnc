#!/usr/bin/env bash
# One-time update from this task branch; argument pins the exact published commit.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Jalankan dengan sudo.' >&2; exit 1; }
[[ $# -eq 1 && $1 =~ ^[0-9a-f]{40}$ ]] || { echo 'Berikan SHA commit lengkap.' >&2; exit 1; }
expected=$1
target='/opt/zetavnc'
repo='https://github.com/sannforvnc/vnc.git'
branch='coderabbit/fix-package-activation/6ac1678d'

[[ -d "$target/.git" && -f "$target/.env" ]] || { echo 'Instalasi ZetaVNC tidak ditemukan.' >&2; exit 1; }
cd "$target"
[[ $(git remote get-url origin) == "$repo" ]] || { echo 'Origin berbeda; checkout tidak diubah.' >&2; exit 1; }
[[ -n $(git branch --show-current) ]] || { echo 'Checkout detached; pilih branch instalasi terlebih dahulu.' >&2; exit 1; }
[[ -z $(git status --porcelain --untracked-files=no) ]] || { echo 'Ada perubahan lokal pada checkout; simpan dahulu.' >&2; exit 1; }
if grep -Eq '^[[:blank:]]*(export[[:blank:]]+)?(DATABASE_URL|PGDATABASE|PGHOST|PGPORT|PGUSER)[[:blank:]]*=' .env; then
  echo 'Database khusus terdeteksi. Buat backup dan jalankan update secara manual.' >&2
  exit 1
fi
exec 9>.git/zetavnc-update.lock
flock -n 9 || { echo 'Proses pembaruan lain sedang berjalan.' >&2; exit 1; }
git fetch --no-tags origin "$branch"
[[ $(git rev-parse FETCH_HEAD) == "$expected" ]] || { echo 'Commit branch tidak cocok; checkout tidak diubah.' >&2; exit 1; }
git merge-base --is-ancestor HEAD FETCH_HEAD || { echo 'Riwayat branch berbeda; checkout tidak diubah.' >&2; exit 1; }
echo 'Mencadangkan database sebelum memperbarui kode...'
runuser -u zetavnc -- env PGDATABASE=zetavnc PGHOST=/var/run/postgresql PGUSER=zetavnc deployment/scripts/backup.sh
git merge --ff-only FETCH_HEAD
bash deployment/scripts/update.sh
