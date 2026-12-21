#!/bin/bash
# Fresh Ubuntu 24.04+ amd64 host exclusively for sandbox evaluation.
set -euo pipefail
root=/opt/zeta-rust
conf=/etc/zeta-rust
if [[ $EUID != 0 ]]; then
  echo 'Instalasi staging harus dijalankan dengan sudo.' >&2
  exit 1
fi
if [[ $(uname -m) != x86_64 ]]; then
  echo 'Instalasi staging memerlukan Linux x86_64.' >&2
  exit 1
fi
for path in "$root" "$conf" /opt/zetavnc; do
  if [[ -e $path || -L $path ]]; then
    echo "Instalasi staging dihentikan: $path sudah ada. Gunakan VPS staging baru." >&2
    exit 1
  fi
done
web=${WEB_HOST:?}
admin=${ADMIN_HOST:?}
for host in "$web" "$admin"; do [[ $host =~ ^[a-z0-9][a-z0-9.-]+[.][a-z]+$ ]]; done
[[ $web != "$admin" && $ADMIN_EMAIL =~ ^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+$ ]]
cd "$(dirname "$(readlink -f "$0")")/.."
[[ -z ${FINTAR_API_KEY:-} || $FINTAR_API_KEY =~ ^ft_test_[a-zA-Z0-9_-]+$ ]]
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
FINTAR_SANDBOX=1
FINTAR_API_KEY=${FINTAR_API_KEY:-}
FINTAR_WEBHOOK_SECRET_TEST=${FINTAR_WEBHOOK_SECRET_TEST:-}
ENV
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
runuser -u zrust -- psql -Xq -v ON_ERROR_STOP=1 -d "$db" < scripts/rust-only.sql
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
ExecStart=$root/%i/zetavnc-port portal
Restart=on-failure
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
echo 'return 503;' > "$conf/proxy.inc"
cat > /etc/nginx/conf.d/zeta-rust.conf <<NGINX
map \$http_upgrade \$zeta_connection { default upgrade; '' close; }
server {
 listen 80;
 server_name $web $admin;
 client_max_body_size 10m;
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
bash deployment/scripts/emulator.sh
bash deployment/scripts/setup-egress.sh
/usr/local/libexec/zeta-egress --check
bash scripts/update.sh "$@"
echo "Sandi awal: $conf/initial-password"
