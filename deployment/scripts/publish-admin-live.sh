#!/usr/bin/env bash
# Publish a compatible admin build without restarting the application.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Jalankan dengan sudo.' >&2; exit 1; }
[[ $# -eq 1 && $1 =~ ^[0-9a-f]{40}$ ]] || { echo 'Berikan SHA commit lengkap.' >&2; exit 1; }
expected=$1
minimum=c05ab5924d0503530cdfb70fbe62f07e934259be
target=/opt/zetavnc
repo=https://github.com/sannforvnc/vnc.git
branch=coderabbit/fix-package-activation/6ac1678d
cd "$target"
[[ $(git remote get-url origin) == "$repo" && -f admin/dist/index.html ]] ||
  { echo 'Checkout atau portal admin ZetaVNC tidak ditemukan.' >&2; exit 1; }
exec 9>.git/zetavnc-update.lock
flock -n 9 || { echo 'Proses pembaruan lain sedang berjalan.' >&2; exit 1; }
git fetch --no-tags origin "$branch"
[[ $(git rev-parse FETCH_HEAD) == "$expected" ]] ||
  { echo 'Commit branch tidak cocok.' >&2; exit 1; }
git merge-base --is-ancestor "$minimum" HEAD ||
  { echo 'Backend belum mendukung portal ini. Jalankan update penuh terlebih dahulu.' >&2; exit 1; }
git merge-base --is-ancestor "$minimum" "$expected" ||
  { echo 'Rilis admin tidak cocok dengan backend.' >&2; exit 1; }
git merge-base --is-ancestor HEAD "$expected" ||
  { echo 'Versi instalasi tidak cocok dengan rilis admin.' >&2; exit 1; }
git diff --quiet HEAD -- backend database package.json package-lock.json ||
  { echo 'Backend memiliki perubahan lokal. Periksa kompatibilitas sebelum update.' >&2; exit 1; }
for dir in admin/dist admin/dist/assets; do
  [[ ! -L $dir ]] || { echo 'Lokasi publikasi berupa symlink.' >&2; exit 1; }
done
work=$(mktemp -d)
stage=
trap 'rm -rf -- "$work"; if [[ -n $stage ]]; then rm -rf -- "$stage"; fi' EXIT
git archive "$expected" admin frontend package.json package-lock.json | tar -x -C "$work"
chown -R zetavnc:zetavnc "$work"
(
  cd "$work"
  runuser -u zetavnc -- env npm_config_cache="$work/.npm-cache" npm ci --include=dev
  runuser -u zetavnc -- ./node_modules/.bin/vite build admin
)
built="$work/admin/dist"
[[ -s $built/index.html && -d $built/assets ]] || { echo 'Build admin tidak lengkap.' >&2; exit 1; }
stage=$(mktemp -d admin/dist/.admin.XXXXXXXX)
mkdir -p admin/dist/assets
publish() {
  install -m 0644 -- "$1" "$stage/file"
  mv -fT -- "$stage/file" "$2"
}
# Preserve old bundles for open tabs and publish the new entry point last.
for file in "$built"/assets/*; do
  dest="admin/dist/assets/${file##*/}"
  if [[ -e $dest ]]; then
    cmp -s -- "$file" "$dest" || { echo "Aset berbeda: ${file##*/}" >&2; exit 1; }
  else
    publish "$file" "$dest"
  fi
done
publish "$built/index.html" admin/dist/index.html
echo 'Portal admin diperbarui. Layanan dan sesi VNC tidak direstart.'
