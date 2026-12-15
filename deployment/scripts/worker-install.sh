#!/usr/bin/env bash
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Jalankan dengan sudo.' >&2; exit 1; }
source /etc/os-release
[[ $ID == ubuntu && ( $VERSION_ID == 22.04 || $VERSION_ID == 24.04 ) ]] || {
  echo 'Worker memerlukan Ubuntu 22.04 atau 24.04.' >&2; exit 1;
}
[[ $# == 2 && $1 =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?$ && $2 =~ ^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$ ]] || {
  echo 'Gunakan perintah pendaftaran dari panel admin.' >&2; exit 1;
}
control=$1
region=$2
app=/opt/zetavnc-worker
config=/etc/zetavnc-worker.env
exec 9>/run/lock/zetavnc-worker-install.lock
flock -n 9 || { echo 'Installer worker sedang berjalan.' >&2; exit 1; }
invite=
if [[ -f $config ]]; then
  grep -Fxq "ZETA_CONTROL_URL=$control" "$config" && grep -Fxq "ZETA_REGION_ID=$region" "$config" || {
    echo 'VPS ini sudah terdaftar ke region lain.' >&2; exit 1;
  }
  key=$(sed -n 's/^ZETA_WORKER_KEY=//p' "$config")
  [[ $key =~ ^[a-f0-9]{64}$ ]] || { echo 'Konfigurasi worker tidak valid.' >&2; exit 1; }
  read -rsp 'Token worker baru (Enter untuk memakai konfigurasi lama): ' invite </dev/tty
else
  key=
  read -rsp 'Token worker: ' invite </dev/tty
  [[ -n $invite ]] || { echo 'Token wajib diisi untuk pemasangan baru.' >&2; exit 1; }
fi
echo
[[ -z $invite || $invite =~ ^[a-f0-9]{64}$ ]] || { echo 'Format token tidak valid.' >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git openssl openjdk-17-jdk-headless ant unzip
command -v docker >/dev/null || apt-get install -y docker.io
if ! node -e 'process.exit(+process.versions.node.split(".")[0]>=24?0:1)' 2>/dev/null; then
  work=$(mktemp)
  curl -fsSL https://deb.nodesource.com/setup_24.x -o "$work"
  bash "$work"
  apt-get install -y nodejs
  rm -f "$work"
fi
systemctl enable --now docker
repo=https://github.com/sannforvnc/vnc.git
branch=coderabbit/zetavnc-j2me-rental-platform/b3a08e2c
if [[ ! -e $app ]]; then
  git clone --single-branch --branch "$branch" "$repo" "$app"
else
  [[ $(git -C "$app" remote get-url origin) == "$repo" ]] || exit 1
  git -C "$app" pull --ff-only origin "$branch"
fi
cd "$app"
npm ci --omit=dev
deployment/scripts/emulator.sh
[[ $(docker run --rm --network none --entrypoint id zetavnc -u) == 12001 ]]
id zetavnc-worker >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin zetavnc-worker
if [[ -n $invite ]]; then
  umask 077
  work=$(mktemp /etc/.zetavnc-worker.XXXXXX)
  printf 'ZETA_CONTROL_URL=%s\nZETA_REGION_ID=%s\nZETA_WORKER_INVITE=%s\nZETA_WORKER_KEY=%s\n' \
    "$control" "$region" "$invite" "${key:-$(openssl rand -hex 32)}" >"$work"
  mv -f "$work" "$config"
fi
unset invite key
install -m 644 deployment/worker/zetavnc-worker{,-update}.service deployment/worker/zetavnc-worker-update.timer /etc/systemd/system/
bash deployment/scripts/setup-egress.sh
systemctl daemon-reload
systemctl enable zetavnc-worker
systemctl restart zetavnc-worker
systemctl is-active --quiet zetavnc-worker
systemctl enable --now zetavnc-worker-update.timer
echo 'Worker berjalan. Periksa status Online di panel admin ZetaVNC.'
