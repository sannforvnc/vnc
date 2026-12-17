#!/bin/bash
set -euo pipefail
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sql(){ runuser -u zetavnc -- psql -XAtq -v ON_ERROR_STOP=1 zetavnc -c "$1"; }
mode=${1:---sync}
case $mode in
 --sync) desired=$(sql "select enabled from edge_policy where requested>coalesce(applied,'epoch') or (enabled and applied<now()-interval '1 day')")
  if [[ -z $desired ]] && ! nft list table inet zeta_edge >/dev/null 2>&1;then desired=$(sql "select enabled from edge_policy where active");fi
  [[ -n $desired ]] || exit 0;;
 --dry-run) desired=t;;
 --off) desired=f; sql 'update edge_policy set enabled=false,requested=now()';;
 *) exit 2;;
esac
count=0
touch "$tmp/http" "$tmp/site"
if [[ $desired == t ]]; then
 for family in 4 6; do
   curl -qfsS --proto '=https' --max-time 20 --retry 2 "https://www.cloudflare.com/ips-v$family" -o "$tmp/$family"
 done
 count=$(python3 - "$tmp" <<'PY'
from pathlib import Path
from ipaddress import ip_network
import sys
p=Path(sys.argv[1]); networks=[]
for v in [4,6]:
 rows=(p/str(v)).read_text().splitlines()
 if not 4<=len(rows)<=256: raise ValueError('Daftar IP tidak lengkap')
 for raw in rows:
  n=ip_network(raw)
  if n.version!=v or not n.is_global or n.prefixlen<(8 if v==4 else 19): raise ValueError('Rentang tidak valid')
  networks.append(str(n))
(p/'http').write_text('geo $realip_remote_addr $zeta_cf { default 0; 127.0.0.1 1; ::1 1;\n'+''.join(n+' 1;\n' for n in networks)+'}\n')
(p/'site').write_text(''.join('set_real_ip_from '+n+';\n' for n in networks)+'real_ip_header CF-Connecting-IP;\nreal_ip_recursive on;\nif ($zeta_cf = 0) { return 403; }\nset $zeta_edge 1;\n')
print(len(networks))
PY
 )
fi
if [[ $mode == --dry-run ]];then cat "$tmp/http" "$tmp/site"; exit 0; fi
base=/etc/nginx/zetavnc-edge
script=$(dirname "$0")/edge-filter.py
python3 "$script" "$tmp/site" >"$tmp/filter"
nft -c -f "$tmp/filter"
if [[ $desired == t ]]; then
  nginx -T 2>/dev/null | grep 'include /etc/nginx/zetavnc-edge/site/' >/dev/null || { echo 'Pasang include Nginx terlebih dahulu'; exit 1; }
fi
install -d "$base/http" "$base/site"
for key in http site;do
 dest=$base/$key/cloudflare.conf
 if [[ -f $dest ]];then cp "$dest" "$tmp/$key.old";else touch "$tmp/$key.old";fi
done
rollback(){ for key in http site;do install -m644 "$tmp/$key.old" "$base/$key/cloudflare.conf";done; }
trap rollback ERR
for key in http site;do install -m644 "$tmp/$key" "$base/$key/cloudflare.conf";done
nginx -t
systemctl reload nginx
if ! nft -f "$tmp/filter"; then
 rollback
 systemctl reload nginx
 exit 1
fi
trap - ERR
[[ $desired == t || $desired == f ]]
sql "update edge_policy set active='$desired',ranges=$count,applied=now() where enabled='$desired'"
