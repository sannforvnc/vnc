#!/bin/bash
# Dedicated worker, not the portal. Hosts are validated again before templating nginx.
set -euo pipefail
host=${1:?hostname}
web=${2:?origin}
[[ $host =~ ^[a-z0-9][a-z0-9.-]+\.[a-z]{2,63}$ && $web =~ ^https://[a-z0-9.-]+$ ]]
cfg=/etc/zetavnc-worker.env
[[ -f $cfg && ! -L $cfg ]]
getent ahosts "$host" >/dev/null || { echo 'DNS worker belum siap'; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get install -y nginx certbot python3-certbot-nginx
site=/etc/nginx/conf.d/zetavnc-view.conf
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [[ ! -f $site ]]; then
 cat >"$site" <<NGINX
server {
 listen 80;
 listen [::]:80;
 server_name $host;
 location = /vnc {
   proxy_pass http://127.0.0.1:6090;
   proxy_http_version 1.1;
   proxy_set_header Upgrade \$http_upgrade;
   proxy_set_header Connection upgrade;
   proxy_set_header X-Real-IP \$remote_addr;
   proxy_buffering off;
   proxy_read_timeout 90s;
 }
 location / { return 404; }
}
NGINX
fi
grep -Fq "server_name $host;" "$site"
nginx -t
systemctl enable --now nginx
systemctl reload nginx
certbot --nginx --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring --redirect -d "$host"
nginx -t
umask 077
awk '!/^ZETA_WEB_ORIGIN=/' "$cfg" >"$work/env"
echo "ZETA_WEB_ORIGIN=$web" >>"$work/env"
install -m600 "$work/env" "$cfg"
