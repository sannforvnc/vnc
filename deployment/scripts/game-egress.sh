#!/bin/bash
set -euo pipefail
umask 077
bridge=zeta-game
subnet=172.30.240.0/24
dns=1.1.1.1
stamp=/run/zeta-egress.sha256
mode=${1:---apply}
network=(docker network create --driver bridge --subnet "$subnet" --ipv6=false
  -o com.docker.network.bridge.enable_icc=false -o com.docker.network.bridge.name="$bridge" zeta-game)
forward="-i $bridge -j ZETA-GAME"
input="-i $bridge -j DROP"
rules() {
  echo '*filter'
  echo ':ZETA-GAME - [0:0]'
  echo '-F ZETA-GAME'
  echo "-A ZETA-GAME ! -s $subnet -j DROP"
  for net in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.168.0.0/16 198.18.0.0/15 224.0.0.0/4 240.0.0.0/4; do
    echo "-A ZETA-GAME -d $net -j DROP"
  done
  # INPUT covers all addresses owned by this host; also deny published ports after DNAT.
  for dev in "$bridge" docker+ br-+ wg+; do echo "-A ZETA-GAME -o $dev -j DROP"; done
  echo '-A ZETA-GAME -m conntrack --ctstate DNAT,INVALID -j DROP'
  echo '-A ZETA-GAME -p tcp -m multiport --dports 25,465,587 -j DROP'
  for proto in tcp udp; do echo "-A ZETA-GAME ! -d $dns -p $proto --dport 53 -j DROP"; done
  if [[ $limiter == hashlimit ]]; then
    echo '-A ZETA-GAME -m conntrack --ctstate NEW -m hashlimit --hashlimit-above 20/sec --hashlimit-burst 40 --hashlimit-mode srcip --hashlimit-name zeta_new -j DROP'
  else
    # Minimal kernels without xt_hashlimit: per-source sliding window, never unlimited.
    echo '-A ZETA-GAME -m conntrack --ctstate NEW -m recent --name zeta_new --set --rsource'
    echo '-A ZETA-GAME -m conntrack --ctstate NEW -m recent --name zeta_new --rcheck --seconds 1 --hitcount 20 --rsource -j DROP'
  fi
  echo '-A ZETA-GAME -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT'
  echo "-A ZETA-GAME -d $dns -p udp --dport 53 -j ACCEPT"
  echo '-A ZETA-GAME -p tcp -j ACCEPT'
  echo '-A ZETA-GAME -j DROP'
  if [[ $mode != --dry-run ]]; then
    # Delete only our own hooks, in the same atomic filter transaction.
    awk -v f="-A DOCKER-USER $forward" -v i="-A INPUT $input" '$0==f || $0==i {sub(/^-A/,"-D");print}' <<<"$before"
  fi
  echo "-I DOCKER-USER 1 $forward"
  echo "-I INPUT 1 $input"
  echo COMMIT
}
limiter=hashlimit
case "$mode" in
  --dry-run) echo "${network[*]}"; rules; exit 0;;
  --apply|--check) ;;
  *) exit 2;;
esac
exec 9>/run/lock/zeta-egress.lock
flock -w 5 9
if [[ $mode == --apply ]]; then
  rm -f "$stamp"
  docker network inspect zeta-game >/dev/null 2>&1 || "${network[@]}" >/dev/null
fi
[[ $(cat /proc/sys/net/bridge/bridge-nf-call-iptables) == 1 ]]
docker network inspect zeta-game | python3 -c '
import json,sys
n, = json.load(sys.stdin)
if (n["Driver"]!="bridge" or n["EnableIPv6"] is not False or n["Internal"] or
    len(n["IPAM"]["Config"])!=1 or n["IPAM"]["Config"][0]["Subnet"]!=sys.argv[1] or
    n["Options"]["com.docker.network.bridge.enable_icc"]!="false" or
    n["Options"]["com.docker.network.bridge.name"]!=sys.argv[2]): sys.exit(1)' "$subnet" "$bridge"
if [[ $mode == --apply ]]; then
  before=$(iptables -w 3 -S)
  if ! rules | iptables-restore -w 3 --test --noflush 2>/dev/null; then limiter=recent; fi
  rules | iptables-restore -w 3 --noflush
fi
snapshot=$(iptables -w 3 -S)
first() { awk -v chain="$1" '$1=="-A" && $2==chain {print;exit}' <<<"$snapshot"; }
[[ $(first FORWARD) == '-A FORWARD -j DOCKER-USER' ]]
[[ $(first DOCKER-USER) == "-A DOCKER-USER $forward" ]]
[[ $(first INPUT) == "-A INPUT $input" ]]
# Seal the kernel-normalized order and policy version, excluding counters.
digest=$({ sha256sum <"$0"; grep '^-A ZETA-GAME ' <<<"$snapshot"; } | sha256sum)
if [[ $mode == --apply ]]; then printf '%s\n' "$digest" >"$stamp"; fi
[[ $(cat "$stamp") == "$digest" ]]
echo OK
