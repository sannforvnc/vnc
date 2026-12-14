#!/bin/bash
set -euo pipefail
source /etc/os-release
[[ $EUID == 0 && $ID == ubuntu && $VERSION_ID == 22.04 ]] || { echo 'Gunakan root pada Ubuntu 22.04'; exit 1; }
cd "$(dirname "$0")/../.."
[[ $PWD == /opt/zetavnc ]] || { echo 'Salin sumber ke /opt/zetavnc'; exit 1; }
nproc
free -h
df -h .
for host in zetavnc.zeetasi.my.id admin.zeetasi.my.id; do getent ahosts "$host"; done
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg postgresql nginx certbot python3-certbot-nginx openjdk-17-jdk ant unzip ufw
command -v docker || apt-get install -y docker.io
if ! node -e 'process.exit(+process.versions.node.split(".")[0]>=24?0:1)' 2>/dev/null; then
 curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/zetavnc-node-setup-$$
 bash /tmp/zetavnc-node-setup-$$
 rm /tmp/zetavnc-node-setup-$$
 apt-get install -y nodejs
fi
systemctl enable --now postgresql docker nginx
id zetavnc >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin zetavnc
runuser -u postgres -- psql -tAc "select 1 from pg_roles where rolname='zetavnc'" | grep -q 1 || runuser -u postgres -- createuser zetavnc
runuser -u postgres -- psql -tAc "select 1 from pg_database where datname='zetavnc'" | grep -q 1 || runuser -u postgres -- createdb -O zetavnc zetavnc
[[ -e .env ]] || install -o root -g zetavnc -m640 .env.example .env
install -d -o zetavnc -g zetavnc -m700 storage/backups
npm ci
npm run build
deployment/scripts/emulator.sh
runuser -u zetavnc -- npm run db
if ! runuser -u zetavnc -- psql -d zetavnc -Atc 'select 1 from admins limit 1' | grep -q 1; then
 read -rsp 'Kata sandi admin pertama (minimal 12 karakter): ' ADMIN_PASSWORD
 [[ ${#ADMIN_PASSWORD} -ge 12 ]]
 export ADMIN_PASSWORD
 runuser -u zetavnc --preserve-environment -- /usr/bin/node --env-file=.env backend/src/setup.js
 unset ADMIN_PASSWORD
fi
for unit in deployment/systemd/*; do [[ -e /etc/systemd/system/${unit##*/} ]] || install -m644 "$unit" /etc/systemd/system/; done
systemctl daemon-reload
systemctl enable --now zetavnc zetavnc-backup.timer
[[ -e /etc/nginx/sites-available/zetavnc ]] || install -m644 deployment/nginx/zetavnc.conf /etc/nginx/sites-available/zetavnc
[[ -e /etc/nginx/sites-enabled/zetavnc ]] || ln -s /etc/nginx/sites-available/zetavnc /etc/nginx/sites-enabled/
nginx -t
systemctl reload nginx
ufw allow 'Nginx Full'
ufw allow "${SSH_PORT:-22}/tcp"
ufw enable
certbot --nginx --redirect --keep-until-expiring -m admin@zeetasi.my.id --agree-tos -n -d zetavnc.zeetasi.my.id -d admin.zeetasi.my.id
deployment/scripts/health-check.sh
