#!/usr/bin/env bash
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Jalankan dengan sudo.' >&2; exit 1; }
source /etc/os-release
[[ ( $ID == ubuntu && ( $VERSION_ID == 22.04 || $VERSION_ID == 24.04 ) ) || ( $ID == debian && $VERSION_ID == 12 ) ]] || {
  echo 'Worker memerlukan Ubuntu 22.04/24.04 atau Debian 12.' >&2; exit 1;
}
managed=0
if [[ ${3:-} == --managed ]]; then managed=1; set -- "$1" "$2"; fi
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
  if ((managed)); then read -r invite; else read -rsp 'Token worker baru (Enter untuk memakai konfigurasi lama): ' invite </dev/tty; fi
else
  key=
  if ((managed)); then read -r invite; else read -rsp 'Token worker: ' invite </dev/tty; fi
  [[ -n $invite ]] || { echo 'Token wajib diisi untuk pemasangan baru.' >&2; exit 1; }
fi
echo
[[ -z $invite || $invite =~ ^[a-f0-9]{64}$ ]] || { echo 'Format token tidak valid.' >&2; exit 1; }
if command -v docker >/dev/null; then
  active=$(docker ps --filter 'name=^/zeta-' -q)
  [[ -z $active ]] || { echo "Tunggu sesi aktif selesai."; exit 1; }
  if systemctl is-active --quiet zetavnc-worker; then
    systemctl stop zetavnc-worker
    trap 'systemctl start zetavnc-worker' EXIT
    active=$(docker ps --filter 'name=^/zeta-' -q)
    [[ -z $active ]] || exit 1
  fi
fi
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
branch=coderabbit/fix-package-activation/6ac1678d
if [[ ! -e $app ]]; then
  git clone --single-branch --branch "$branch" "$repo" "$app"
else
  [[ $(git -C "$app" remote get-url origin) == "$repo" ]] || exit 1
  git -C "$app" pull --ff-only origin "$branch"
fi
cd "$app"
npm ci --omit=dev
if [[ -f /etc/zetavnc-worker.image ]]; then
  read -r image </etc/zetavnc-worker.image
  [[ $image =~ ^[a-z0-9][a-z0-9./:_-]+@sha256:[a-f0-9]{64}$ ]]
  deployment/scripts/emulator.sh --jar-only
  docker pull "$image"
  docker tag "$image" zetavnc
else
  deployment/scripts/emulator.sh
fi
[[ $(docker run --rm --network none --entrypoint id zetavnc -u) == 12001 ]]
id zetavnc-worker >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin zetavnc-worker
if [[ -n $invite ]]; then
  if [[ -z $key ]]; then key=$(openssl rand -hex 32); fi
  [[ $key =~ ^[a-f0-9]{64}$ ]]
  umask 077
  work=$(mktemp /etc/.zetavnc-worker.XXXXXX)
  printf 'ZETA_CONTROL_URL=%s\nZETA_REGION_ID=%s\nZETA_WORKER_INVITE=%s\nZETA_WORKER_KEY=%s\n' \
    "$control" "$region" "$invite" "$key" >"$work"
  if [[ -f $config ]]; then
    awk '!/^ZETA_(CONTROL_URL|REGION_ID|WORKER_INVITE|WORKER_KEY)=/' "$config" >>"$work"
  fi
  mv -f "$work" "$config"
fi
unset invite key
install -m 644 deployment/worker/zetavnc-worker{,-update}.service deployment/worker/zetavnc-worker-update.timer /etc/systemd/system/
bash deployment/scripts/setup-egress.sh
systemctl daemon-reload
if ((managed)); then trap - EXIT; exit 0; fi
systemctl enable zetavnc-worker
systemctl restart zetavnc-worker
systemctl is-active --quiet zetavnc-worker
systemctl enable --now zetavnc-worker-update.timer
echo 'Worker berjalan. Periksa status Online di panel admin ZetaVNC.'
