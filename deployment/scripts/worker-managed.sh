#!/bin/bash
# Forced SSH command. Read a fixed action, never execute shell text from stdin.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive
cd /
read -r action
exec 8>/run/lock/zeta-managed.lock
flock -n 8
base=/opt/zetavnc-worker
cfg=/etc/zetavnc-worker.env
idle(){
 if command -v docker >/dev/null; then
   running=$(docker ps -q --filter 'name=^/zeta-') || exit 1
   [[ -z $running ]] || exit 1
 fi
}
case $action in
 rotate|commit-key)
   read -r key
   [[ $key =~ ^ssh-ed25519[[:space:]][a-zA-Z0-9+/]{68}$ ]]
   keys=/var/lib/zeta-deploy/.ssh/authorized_keys
   temp=$(mktemp /var/lib/zeta-deploy/.ssh/new.XXXXXX)
   if [[ $action == rotate ]]; then cat "$keys" >"$temp"; fi
   printf 'restrict,command="sudo -n /usr/local/libexec/zeta-managed" %s\n' "$key" >>"$temp"
   chmod 644 "$temp"
   mv "$temp" "$keys"
   exit;;
 test) systemctl is-active --quiet zetavnc-worker; exit;;
 log) journalctl -u zetavnc-worker -n 25 -o cat --no-pager | awk '/^Jaringan game/{print "NETWORK"} /Started|Starting/{print "START"} /Stopped|Stopping/{print "STOP"} /Failed|failed/{print "FAIL"}'; exit;;
 restart) idle; systemctl restart zetavnc-worker; exit;;
 update) idle; bash "$base/deployment/scripts/worker-update.sh"; exit;;
 uninstall)
   idle
   for unit in zetavnc-worker-update.timer zetavnc-worker.service; do
    if [[ -f /etc/systemd/system/$unit ]]; then systemctl disable --now "$unit"; fi
   done
   idle
   rm -f /etc/zetavnc-worker.image
   if [[ -f /etc/nginx/conf.d/zetavnc-view.conf ]]; then
    rm /etc/nginx/conf.d/zetavnc-view.conf
    nginx -t
    systemctl reload nginx
   fi
   rm -f /etc/systemd/system/zetavnc-worker{,-update}.service /etc/systemd/system/zetavnc-worker-update.timer "$cfg"
   systemctl daemon-reload
   rm -f /var/lib/zeta-deploy/.ssh/authorized_keys /etc/sudoers.d/zeta-deploy
   usermod -L zeta-deploy
   exit;;
 install) ;;
 *) exit 1;;
esac
read -r control
read -r region
read -r host
read -r web
read -r sshport
read -r invite
read -r public
read -r zram
read -r keyonly
read -r network
[[ $network =~ ^[01]$ ]]
[[ $zram =~ ^[01]$ && $keyonly =~ ^[01]$ ]]
[[ $control =~ ^https://[a-z0-9.-]+$ && $web =~ ^https://[a-z0-9.-]+$ && $host =~ ^[a-z0-9.-]+$ && $region =~ ^[a-f0-9-]{36}$ && $sshport =~ ^[0-9]{1,5}$ && $public =~ ^[01]$ ]]
[[ $invite =~ ^[a-f0-9]{64}$ || ( -z $invite && -f $cfg ) ]]
echo CHECK
source /etc/os-release
case "$ID:$VERSION_ID" in ubuntu:22.04|ubuntu:24.04|debian:12) ;; *) exit 1;; esac
[[ ! -d /opt/zetavnc && $(df -Pm /opt | awk 'NR==2{print $4}') -ge 4096 ]]
[[ $(timedatectl show -p NTPSynchronized --value) == yes ]]
getent ahosts "$host" >/dev/null
ram=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
((ram>=1024))
echo "SPECS $ram $(nproc)"
if [[ ! -f /etc/nginx/conf.d/zetavnc-view.conf ]]; then
 ports=$(ss -lntH '( sport = :80 or sport = :443 or sport = :6090 )')
 [[ -z $ports ]] || exit 1
fi
echo PACKAGES
apt-get update
apt-get install -y ca-certificates curl ufw
echo DOCKER
if ! command -v docker >/dev/null; then
 install -d -m755 /etc/apt/keyrings
 curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
 chmod 644 /etc/apt/keyrings/docker.asc
 echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" >/etc/apt/sources.list.d/docker.list
 apt-get update
 apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin
fi
systemctl enable --now docker
idle
echo FIREWALL
# A NAT mapping may use a different external port. Preserve the actual SSH listener.
ss -lntH "sport = :$sshport" | grep -q . || { echo 'SSH port mismatch'; exit 1; }
ufw allow "$sshport/tcp"
ufw allow 80/tcp
ufw allow 443/tcp
if [[ $public == 1 ]]; then ufw allow 25000:25099/tcp; fi
ufw default deny incoming
ufw --force enable
echo AGENT
printf '%s\n' "$invite" | bash /usr/local/libexec/zeta-install "$control" "$region" --managed
unset invite
cd "$base"
echo TLS
bash deployment/scripts/worker-gateway.sh "$host" "$web"
if [[ $public == 1 ]]; then
 sed -i '/^VNC_EXTERNAL_MODE=/d;/^VNC_PUBLIC_HOST=/d' "$cfg"
 printf 'VNC_EXTERNAL_MODE=public\nVNC_PUBLIC_HOST=%s\n' "$host" >>"$cfg"
fi
if [[ $network == 1 ]]; then
 /usr/local/libexec/zeta-egress --check
 sed -i '/^GAME_NETWORK=/d' "$cfg"
 echo 'GAME_NETWORK=restricted' >>"$cfg"
fi
if [[ $zram == 1 ]]; then
  echo ZRAM
  apt-get install -y zram-tools
  systemctl enable --now zramswap
  swapon --show=NAME --noheadings | grep -q '^/dev/zram'
  echo 'vm.swappiness = 60' >/etc/sysctl.d/80-zetavnc-swap.conf
  sysctl -p /etc/sysctl.d/80-zetavnc-swap.conf
fi
echo ORBIT
bash game/build.sh
bash scripts/bench-region.sh 1 >/dev/null
echo SERVICE
systemctl enable zetavnc-worker
systemctl restart zetavnc-worker
systemctl enable --now zetavnc-worker-update.timer
systemctl is-active --quiet zetavnc-worker

if [[ $keyonly == 1 ]]; then
  echo KEYONLY
  drop=/etc/ssh/sshd_config.d/00-zetavnc.conf
  [[ -d /etc/ssh/sshd_config.d && ( ! -e $drop || -f $drop ) ]]
  if [[ ! -f $drop ]]; then
    printf '%s\n' 'PasswordAuthentication no' 'KbdInteractiveAuthentication no' >"$drop"
    if ! sshd -t || ! sshd -T | grep -x 'passwordauthentication no' || ! systemctl reload ssh; then
      rm -f "$drop"
      exit 1
    fi
  fi
fi
