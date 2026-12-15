#!/bin/bash
# Optional guard on a dedicated Viewer port range. Session checks remain in Node.
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
mode=${1:---sync}
if [[ $mode == --off ]];then
 if nft list table inet zeta_viewer >/dev/null 2>&1;then nft delete table inet zeta_viewer;fi
 exit 0
fi
if [[ $mode == --dry-run ]];then
 first=25000; last=25099
else
 [[ $mode == --sync ]]
 read -r first last < <(node --input-type=module <<'JS'
import {parseEnv} from 'node:util';import {readFileSync} from 'node:fs';
import {publicVncConfig} from './backend/src/external-vnc.js';
const env=parseEnv(readFileSync('.env','utf8'));if(env.VNC_EXTERNAL_MODE!=='public')process.exit(1);
const {first,last}=publicVncConfig(env);console.log(first,last);
JS
 )
fi
[[ $first =~ ^[0-9]+$ && $last =~ ^[0-9]+$ && $first -ge 1024 && $last -le 65535 && $last -ge $first ]]
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/init" <<RULES
add table inet zeta_viewer
delete table inet zeta_viewer
table inet zeta_viewer {
 set v4 { type ipv4_addr; flags interval,timeout; timeout 20s; }
 set v6 { type ipv6_addr; flags interval,timeout; timeout 20s; }
 chain input { type filter hook input priority -11; policy accept;
  tcp dport $first-$last ct state new jump check_peer
 }
 chain check_peer {
  ip saddr != @v4 drop
  ip6 saddr != @v6 drop
  meter starts4 { ip saddr timeout 1m limit rate over 20/minute burst 10 packets } drop
  meter starts6 { ip6 saddr timeout 1m limit rate over 20/minute burst 10 packets } drop
 }
}
RULES
if [[ $mode == --dry-run ]];then cat "$tmp/init";exit 0;fi
if ! nft list table inet zeta_viewer >/dev/null 2>&1 || ! cmp -s /run/zeta-viewer.rules "$tmp/init";then
 sysctl -q -w net.ipv4.tcp_syncookies=1
 nft -f "$tmp/init"
 install -m600 "$tmp/init" /run/zeta-viewer.rules
fi
runuser -u zetavnc -- psql -XAtq -v ON_ERROR_STOP=1 zetavnc -c "select distinct ip from user_vnc_ips p join session_vnc_ips j on j.ip_id=p.id join emulator_instances i on i.id=j.instance and i.uid=p.uid join users u on u.id=p.uid where not u.suspended and least(p.expires,j.expires)>now() and i.ended is null and i.state='Online'" > "$tmp/peers"
python3 - "$tmp/peers" <<'PY' | nft -f -
import ipaddress, sys
print('flush set inet zeta_viewer v4\nflush set inet zeta_viewer v6')
for raw in open(sys.argv[1]):
 n=ipaddress.ip_network(raw.strip())
 if n.prefixlen!=(32 if n.version==4 else 64): raise ValueError('Invalid Viewer peer')
 print(f'add element inet zeta_viewer v{n.version} {{ {n} }}')
PY
