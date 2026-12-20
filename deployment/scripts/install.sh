#!/bin/bash
set -euo pipefail
umask 022
source /etc/os-release
[[ $EUID == 0 && $ID == ubuntu && $VERSION_ID == 22.04 ]] || { echo 'Gunakan root pada Ubuntu 22.04'; exit 1; }
cd "$(dirname "$0")/../.."
[[ $PWD == /opt/zetavnc ]] || { echo 'Salin sumber ke /opt/zetavnc'; exit 1; }
nproc
free -h
df -h .
set +x
input_key=${SMTP2GO_API_KEY:-}
unset SMTP2GO_API_KEY
force=0
yes=0
public=0
restore=0
while (($#)); do
 case "$1" in
 --smtp2go-key-file) input_key=$(<"$2"); shift;;
 --restore) restore=1;;
 --force) force=1;;
 --yes) yes=1;;
 --update-vnc-public) public=1;;
 *) echo "Opsi installer tidak dikenal"; exit 1;;
 esac
 shift
done
source deployment/scripts/portal-common.sh
if ! { exec 3</dev/tty; } 2>/dev/null; then echo 'Gunakan terminal interaktif.' >&2; exit 1; fi
source deployment/scripts/gateway-env.sh
if ((restore)); then
  source deployment/scripts/restore-node.sh
  recovery_preflight
elif [[ -e .restore-pending ]]; then
  echo 'Pemulihan belum selesai. Periksa panduan RECOVERY sebelum melanjutkan.' >&2
  exit 1
else
  zeta_prompt_fintar .env
fi
# Prompt before dependency installation so a new installation needs no later input.
if ((!restore)) && ! { command -v psql >/dev/null && id zetavnc >/dev/null 2>&1 && runuser -u zetavnc -- psql -d zetavnc -Atqc 'select 1 from admins limit 1' 2>/dev/null | grep -q 1; }; then
  echo 'Kata sandi ini hanya dipakai jika admin pertama belum ada.' >&2
  while :; do
    IFS= read -r -s -u 3 -p 'Kata sandi admin pertama (minimal 12 karakter): ' ZETA_ADMIN_PASSWORD || { echo >&2; exit 1; }
    echo >&2
    [[ ${#ZETA_ADMIN_PASSWORD} -ge 12 ]] && break
    echo 'Kata sandi terlalu pendek.' >&2
  done
fi
exec 3<&-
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
getent group zetavnc >/dev/null || groupadd --system zetavnc
id zetavnc >/dev/null 2>&1 || useradd --system --gid zetavnc --create-home --shell /usr/sbin/nologin zetavnc
if ((restore)); then recovery_stage; fi
runuser -u postgres -- psql -tAc "select 1 from pg_roles where rolname='zetavnc'" | grep -q 1 || runuser -u postgres -- createuser zetavnc
if ((!restore)); then runuser -u postgres -- psql -tAc "select 1 from pg_database where datname='zetavnc'" | grep -q 1 || runuser -u postgres -- createdb -O zetavnc zetavnc; fi
if ((restore)); then
  recovery_import
elif [[ -e .env ]]; then
  [[ -f .env && ! -L .env ]] || exit 1
  install -d -m700 /var/backups/zetavnc
  install -m600 .env "/var/backups/zetavnc/install-$(date +%s)-$$.env"
else
  install -o root -g zetavnc -m640 .env.example .env
fi
if ((!restore)); then bash deployment/scripts/cloud-key.sh; fi
configure_portal "" "" "" "" "$force"
for host in "$WEB_HOST" "$ADMIN_HOST"; do getent ahosts "$host"; done
if ((!restore)); then zeta_save_fintar .env; fi
install -d -o zetavnc -g zetavnc -m700 storage/backups
npm ci
build_portal
deployment/scripts/emulator.sh
runuser -u zetavnc -- npm run db
if ((restore)); then recovery_verify; fi
mail_key
runuser -u zetavnc -- npm run seed:starter
if ! runuser -u zetavnc -- psql -d zetavnc -Atc 'select 1 from admins limit 1' | grep -q 1; then
 [[ -n ${ZETA_ADMIN_PASSWORD:-} && ${#ZETA_ADMIN_PASSWORD} -ge 12 ]] || { echo 'Admin belum ada; jalankan ulang installer.' >&2; exit 1; }
 export ADMIN_PASSWORD="$ZETA_ADMIN_PASSWORD"
 runuser -u zetavnc --preserve-environment -- /usr/bin/node --env-file=.env backend/src/setup.js
 unset ADMIN_PASSWORD ZETA_ADMIN_PASSWORD
fi
for unit in deployment/systemd/*; do [[ -e /etc/systemd/system/${unit##*/} ]] || install -m644 "$unit" /etc/systemd/system/; done
systemctl daemon-reload
[[ -e /etc/nginx/sites-available/zetavnc ]] || node deployment/scripts/portal-config.mjs template "$WEB_HOST" "$ADMIN_HOST" >/etc/nginx/sites-available/zetavnc
[[ -e /etc/nginx/sites-enabled/zetavnc ]] || ln -s /etc/nginx/sites-available/zetavnc /etc/nginx/sites-enabled/
nginx -t
systemctl reload nginx
ufw allow 'Nginx Full'
ufw allow "${SSH_PORT:-22}/tcp"
ufw --force enable
bash deployment/scripts/setup-egress.sh
if ((public)); then bash deployment/scripts/vnc-public.sh; fi
certbot --nginx --redirect --keep-until-expiring -m "$ADMIN_EMAIL" --agree-tos -n -d "$WEB_HOST" -d "$ADMIN_HOST"
systemctl enable --now zetavnc zetavnc-backup.timer
deployment/scripts/health-check.sh
for host in "$WEB_HOST" "$ADMIN_HOST"; do
  curl -fsS --max-time 15 --resolve "$host:443:127.0.0.1" "https://$host/api/health" >/dev/null
done
bash deployment/scripts/publish-worker-release.sh
echo "Instalasi selesai. Pelanggan: https://$WEB_HOST"
echo "Admin: https://$ADMIN_HOST/login ($ADMIN_EMAIL)"
summary
echo "URL webhook Fintar: https://$WEB_HOST/api/fintar/webhook (daftarkan di dashboard Fintar)."
