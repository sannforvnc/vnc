#!/usr/bin/env bash
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo 'Jalankan installer dengan sudo.' >&2; exit 1; }
source /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 22.04 ]] || { echo 'Installer memerlukan Ubuntu 22.04.' >&2; exit 1; }
mode=install
case ${1:-} in
  --update*) mode=$1;;
  install) shift;;
  --smtp2go-key-file|--force|--yes|'') ;;
  *) echo "Opsi tidak dikenal"; exit 1;;
esac
if [[ ( "$mode" != install && $# -gt 1 ) || ( "$mode" != install && "$mode" != --update && "$mode" != --update-vpn && "$mode" != --update-vnc-public ) ]]; then
  echo 'Gunakan install.sh atau install.sh --update[-vpn|-vnc-public].' >&2
  exit 1
fi
if [[ "$mode" == install ]] && ! { true </dev/tty; } 2>/dev/null; then
  echo 'Gunakan terminal interaktif untuk memasukkan API key dan kata sandi admin.' >&2
  exit 1
fi

repo='https://github.com/sannforvnc/vnc.git'
branch='coderabbit/fix-package-activation/6ac1678d'
target='/opt/zetavnc'
if [[ "$mode" != install && ( ! -d "$target/.git" || ! -f "$target/.env" ) ]]; then
  echo 'Instalasi ZetaVNC tidak ditemukan di /opt/zetavnc; gunakan installer biasa.' >&2
  exit 1
fi
if ! command -v git >/dev/null 2>&1; then
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y git ca-certificates
fi
if [[ ! -e "$target" ]]; then
  git clone --single-branch --branch "$branch" "$repo" "$target"
else
  [[ -d "$target/.git" ]] || { echo "$target sudah ada dan bukan checkout Git; tidak diubah." >&2; exit 1; }
  [[ $(git -C "$target" remote get-url origin) == "$repo" ]] || { echo 'Origin berbeda; checkout tidak diubah.' >&2; exit 1; }
  [[ $(git -C "$target" branch --show-current) == "$branch" ]] || { echo 'Branch berbeda; checkout tidak diubah.' >&2; exit 1; }
  [[ -z $(git -C "$target" status --porcelain --untracked-files=no) ]] || { echo 'Ada perubahan lokal pada checkout; simpan dahulu.' >&2; exit 1; }
  exec 9>"$target/.git/zetavnc-update.lock"
  flock -n 9 || { echo 'Proses pembaruan lain sedang berjalan.' >&2; exit 1; }
  git -C "$target" fetch origin "$branch"
  if [[ $(git -C "$target" rev-parse HEAD) != $(git -C "$target" rev-parse FETCH_HEAD) ]]; then
    git -C "$target" merge-base --is-ancestor HEAD FETCH_HEAD || { echo 'Riwayat branch berbeda; checkout tidak diubah.' >&2; exit 1; }
    if [[ "$mode" == install && -e "$target/.env" ]]; then
      echo 'Mencadangkan database sebelum memperbarui instalasi...'
      runuser -u zetavnc -- "$target/deployment/scripts/backup.sh"
    fi
    git -C "$target" merge --ff-only FETCH_HEAD
  fi
fi
if [[ "$mode" != install ]]; then
  exec bash "$target/deployment/scripts/update.sh" "$mode"
fi
exec bash "$target/deployment/scripts/install.sh" "$@"
