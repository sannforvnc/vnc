#!/usr/bin/env bash
# Build the customer portal in isolation and publish static files without a service restart.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Jalankan dengan sudo.' >&2; exit 1; }
[[ $# -eq 1 && $1 =~ ^[0-9a-f]{40}$ ]] || { echo 'Berikan SHA commit lengkap.' >&2; exit 1; }
expected=$1
target='/opt/zetavnc'
repo='https://github.com/sannforvnc/vnc.git'
branch='coderabbit/fix-package-activation/6ac1678d'
minimum='5f7f1ed3b27a9f235648bd112a20a15206740378'
cd "$target"
[[ $(git remote get-url origin) == "$repo" && -f frontend/dist/index.html ]] ||
  { echo 'Checkout atau frontend ZetaVNC tidak ditemukan.' >&2; exit 1; }
exec 9>.git/zetavnc-update.lock
flock -n 9 || { echo 'Proses pembaruan lain sedang berjalan.' >&2; exit 1; }
git fetch --no-tags origin "$branch"
[[ $(git rev-parse FETCH_HEAD) == "$expected" ]] ||
  { echo 'Commit branch tidak cocok.' >&2; exit 1; }
git merge-base --is-ancestor "$minimum" HEAD ||
  { echo 'Backend lama belum mendukung rilis portal ini. Jadwalkan update penuh terlebih dahulu.' >&2; exit 1; }

dist=frontend/dist
for dir in "$dist" "$dist/assets" "$dist/tutorial"; do
  [[ ! -L "$dir" ]] || { echo 'Lokasi publikasi berupa symlink.' >&2; exit 1; }
done
work=$(mktemp -d)
stage=
trap 'rm -rf -- "$work"; if [[ -n $stage ]]; then rm -rf -- "$stage"; fi' EXIT
git archive "$expected" frontend package.json package-lock.json | tar -x -C "$work"
chown -R zetavnc:zetavnc "$work"
(
  # Vite builds outside the live checkout. Forward only public Firebase fields.
  if [[ -f .env ]] && grep -q '^VITE_FIREBASE_PROJECT_ID=' .env; then
    values=$(node deployment/scripts/portal-config.mjs export)
    while IFS= read -r pair; do
      if [[ $pair == VITE_FIREBASE_*=* ]]; then export "$pair"; fi
    done <<<"$values"
  fi
  cd "$work"
  runuser -u zetavnc -- env npm_config_cache="$work/.npm-cache" npm ci --include=dev
  runuser -u zetavnc -- ./node_modules/.bin/vite build frontend
)
built="$work/frontend/dist"
[[ -s "$built/index.html" ]]
test -d "$built/assets"
test -d "$built/tutorial"
for media in panduan-zetavnc-v1 panduan-vps-v1 panduan-akun-cloud-v1; do
  [[ -s "$built/tutorial/$media.mp4" && -s "$built/tutorial/$media.vtt" ]]
done

stage=$(mktemp -d "$dist/.portal.XXXXXXXX")
mkdir -p "$dist/assets" "$dist/tutorial"
publish() {
  install -m 0644 -- "$1" "$stage/file"
  mv -fT -- "$stage/file" "$2"
}
# Keep old bundles for customers with an already open page.
for file in "$built"/assets/*; do
  dest="$dist/assets/${file##*/}"
  if [[ -e "$dest" ]]; then
    cmp -s -- "$file" "$dest" || { echo "Aset berbeda: ${file##*/}" >&2; exit 1; }
  else
    publish "$file" "$dest"
  fi
done
for file in "$built"/tutorial/*; do
  [[ ${file##*/} == index.html ]] || publish "$file" "$dist/tutorial/${file##*/}"
done
publish "$built/tutorial/index.html" "$dist/tutorial/index.html"
publish "$built/index.html" "$dist/index.html"
echo 'Portal pelanggan dan video diperbarui. Aplikasi, database dan sesi VNC/AFK tidak direstart.'
