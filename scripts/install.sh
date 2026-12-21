#!/bin/bash
# Fresh Ubuntu 24.04+ amd64 host dedicated Rust host.
set -euo pipefail
root=/opt/zeta-rust
conf=/etc/zeta-rust
if [[ $EUID != 0 ]]; then
  echo 'Instalasi harus dijalankan dengan sudo.' >&2
  exit 1
fi
if [[ $(uname -m) != x86_64 ]]; then
  echo 'Instalasi memerlukan Linux x86_64.' >&2
  exit 1
fi
for path in "$root" "$conf" /opt/zetavnc; do
  if [[ -e $path || -L $path ]]; then
    echo "Instalasi dihentikan: $path sudah ada. Gunakan VPS baru." >&2
    exit 1
  fi
done
if [[ -f /root/zeta.env ]]; then
  set -a
  source /root/zeta.env
  set +a
fi
web=${WEB_HOST:-zetavnc.zeetasi.cloud}
ADMIN_EMAIL=${ADMIN_EMAIL:-admin@zeetasi.cloud}
admin=${ADMIN_HOST:-admin.zeetasi.cloud}
for host in "$web" "$admin"; do [[ $host =~ ^[a-z0-9][a-z0-9.-]+[.][a-z]+$ ]]; done
[[ $web != "$admin" && $ADMIN_EMAIL =~ ^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+$ ]]
cd "$(dirname "$(readlink -f "$0")")/.."
[[ -z ${FINTAR_API_KEY:-} || $FINTAR_API_KEY =~ ^ft_(test|live)_[a-zA-Z0-9_-]+$ ]]
[[ ${FINTAR_WEBHOOK_SECRET_TEST:-} =~ ^[a-zA-Z0-9_.=-]*$ ]]
if [[ -n ${ZETA_DUMP:-} && -z ${VPS_SECRET_KEY:-} ]]; then
  echo "Backup tanpa kunci stok: mulai database baru, arsip tidak diubah." >&2
  unset ZETA_DUMP
fi
if [[ -n ${VPS_SECRET_KEY:-} && ! $VPS_SECRET_KEY =~ ^[a-zA-Z0-9+/]{43}=$ ]]; then
  echo "Format VPS_SECRET_KEY tidak valid" >&2
  exit 1
fi
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y iptables postgresql docker.io nginx certbot python3-certbot-nginx curl openssl python3 unzip postfix ant openjdk-17-jdk-headless git
systemctl enable --now postgresql docker nginx
useradd -r -m -G docker -s /usr/sbin/nologin zrust
install -d "$root/releases" "$conf"
install -d -o zrust -m700 "$root/backups"
runuser -u postgres -- createuser zrust
db=zeta_rust_test_site
mode=portal
sandbox=1
if [[ ${FINTAR_API_KEY:-} == ft_live_* ]]; then
 db=zeta_rust_site
 mode=site
 sandbox=0
fi
if [[ -n ${ZETA_DUMP:-} ]]; then
  [[ ${ZETA_DUMP_SHA256:-} =~ ^[a-f0-9]{64}$ ]]
  echo "$ZETA_DUMP_SHA256  $ZETA_DUMP" | sha256sum -c -
  # Only accept a trusted, isolated staging dump.
  runuser -u postgres -- createdb -O zrust "$db"
  runuser -u zrust -- pg_restore --single-transaction --no-owner --no-privileges -d "$db" < "$ZETA_DUMP"
else
  runuser -u postgres -- createdb -O zrust "$db"
fi
umask 077
cat > "$conf/site.env" <<ENV
WEB_HOST=$web
ADMIN_HOST=$admin
PGDATABASE=$db
GAME_NETWORK=restricted
VPS_SECRET_KEY=${VPS_SECRET_KEY:-$(openssl rand -base64 32)}
PLAYER_SECRET=$(openssl rand -hex 32)
EMAIL_PEPPER=$(openssl rand -hex 32)
ZETA_SENDMAIL=/usr/sbin/sendmail
FINTAR_SANDBOX=$sandbox
FINTAR_API_KEY=${FINTAR_API_KEY:-}
FINTAR_WEBHOOK_SECRET_TEST=${FINTAR_WEBHOOK_SECRET_TEST:-}
ENV
for var in FINTAR_WEBHOOK_SECRET CIVO_TOKEN CIVO_REGION CIVO_NETWORK CIVO_FIREWALL CIVO_IMAGE CIVO_SIZE CIVO_PLAN CIVO_ORDER_CENTS TELEGRAM_BOT_TOKEN TELEGRAM_CHAT_ID ZETA_WORKERS; do
  if [[ -n ${!var:-} ]]; then
    [[ ${!var} =~ ^[a-zA-Z0-9.,:/_+=-]+$ ]] || { echo "Format $var tidak valid"; exit 1; }
    printf '%s=%s\n' "$var" "${!var}" >> "$conf/site.env"
  fi
done
openssl rand -hex 20 > "$conf/initial-password"
install -m755 zetavnc-port "$root/bootstrap"
cp -r database "$root/"
chmod -R a+rX "$root/database"
(
 cd "$root"
 export PGDATABASE="$db" ADMIN_EMAIL
 ADMIN_PASSWORD=$(cat "$conf/initial-password")
 export ADMIN_PASSWORD
 runuser -u zrust -- ./bootstrap migrate database/migrations
)
rm "$root/bootstrap"
umask 022
cat > /etc/systemd/system/zeta-rust@.service <<UNIT
[Unit]
After=postgresql.service docker.service
[Service]
User=zrust
WorkingDirectory=$root/%i
EnvironmentFile=$conf/site.env
Environment=PORT=%i
ExecStart=$root/%i/zetavnc-port $mode
Restart=on-failure
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
echo 'return 503;' > "$conf/proxy.inc"
cp "$conf/proxy.inc" "$conf/hook.inc"
cat > "$conf/maintenance.html" <<'HTML'
<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ZetaVNC</title>
<style>body{background:#fff9ed;color:#211943;display:grid;place-items:center;min-height:90vh;font:18px/1.5 system-ui}main{background:white;border-top:6px solid coral;border-radius:24px;padding:2rem;max-width:28rem}b{color:#5835c4}</style>
<main><b>ZetaVNC</b><h1>Layanan sedang disiapkan</h1>Silakan kembali beberapa saat lagi. Jika sudah membayar, jangan ulangi pembayaran.</main></html>
HTML
cat > /etc/nginx/conf.d/zeta-rust.conf <<NGINX
map \$http_upgrade \$zeta_connection { default upgrade; '' close; }
server {
 listen 80;
 server_name $web $admin;
 client_max_body_size 10m;
 error_page 503 /maintenance.html;
 location = /maintenance.html { internal; root $conf; }
 location = /api/fintar/webhook {
  include $conf/hook.inc;
  proxy_set_header Host \$host;
 }
 location / {
  include $conf/proxy.inc;
  proxy_http_version 1.1;
  proxy_set_header Host \$host;
  proxy_set_header X-Real-IP \$remote_addr;
  proxy_set_header Upgrade \$http_upgrade;
  proxy_set_header Connection \$zeta_connection;
  proxy_read_timeout 120s;
 }
}
NGINX
nginx -t
systemctl reload nginx
certbot --nginx --redirect --non-interactive --agree-tos -m "$ADMIN_EMAIL" -d "$web" -d "$admin"
bash deployment/scripts/emulator.sh || echo "Periksa build emulator"
bash deployment/scripts/setup-egress.sh
/usr/local/libexec/zeta-egress --check || echo "Periksa firewall"
install -m644 scripts/zeta-ops.* /etc/systemd/system/
systemctl daemon-reload
install -m755 scripts/update.sh "$root/update.sh"
bash scripts/update.sh "$@"
echo "Sandi awal: $conf/initial-password"
