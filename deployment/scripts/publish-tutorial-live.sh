#!/usr/bin/env bash
# Publish only the tutorial into the static directory read by the live portal.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Jalankan dengan sudo.' >&2; exit 1; }
[[ $# -eq 1 && $1 =~ ^[0-9a-f]{40}$ ]] || { echo 'Berikan SHA commit lengkap.' >&2; exit 1; }
expected=$1
target='/opt/zetavnc'
repo='https://github.com/sannforvnc/vnc.git'
branch='coderabbit/fix-package-activation/6ac1678d'
cd "$target"
[[ $(git remote get-url origin) == "$repo" && -f frontend/dist/index.html ]] ||
  { echo 'Checkout atau frontend ZetaVNC tidak ditemukan.' >&2; exit 1; }
exec 9>.git/zetavnc-update.lock
flock -n 9 || { echo 'Proses pembaruan lain sedang berjalan.' >&2; exit 1; }
git fetch --no-tags origin "$branch"
[[ $(git rev-parse FETCH_HEAD) == "$expected" ]] ||
  { echo 'Commit branch tidak cocok.' >&2; exit 1; }

dest=frontend/dist/tutorial
[[ ! -L frontend/dist && ! -L "$dest" ]] || { echo 'Lokasi tutorial berupa symlink.' >&2; exit 1; }
stage=$(mktemp -d frontend/dist/.tutorial.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
files=(tutorial-v1.css panduan-zetavnc-v1.mp4 panduan-zetavnc-v1.vtt index.html)
for file in "${files[@]}"; do
  git show "$expected:frontend/public/tutorial/$file" > "$stage/$file"
  [[ -s "$stage/$file" ]]
  chmod 0644 "$stage/$file"
done
mkdir -p -- "$dest"
for file in "${files[@]}"; do
  mv -fT -- "$stage/$file" "$dest/$file"
done
echo 'Tutorial tersedia di /tutorial/. Layanan aplikasi, emulator dan AFK tidak direstart.'
