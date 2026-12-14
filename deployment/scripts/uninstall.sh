#!/bin/bash
set -eu
systemctl disable --now zetavnc-backup.timer zetavnc
if [[ $(readlink /etc/nginx/sites-enabled/zetavnc || true) == /etc/nginx/sites-available/zetavnc ]]; then unlink /etc/nginx/sites-enabled/zetavnc; fi
nginx -t
systemctl reload nginx
echo 'Layanan dinonaktifkan. Database, volume, konfigurasi dan cadangan tetap disimpan.'
