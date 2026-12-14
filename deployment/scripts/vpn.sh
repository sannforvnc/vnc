#!/bin/bash
set -euo pipefail
umask 077
[[ $EUID -eq 0 ]] || { echo 'Jalankan dengan sudo.' >&2; exit 1; }
cd "$(dirname "$0")/../.."
fail() { echo "$*" >&2; exit 1; }
iface=wg-zeta
address=10.77.240.1
subnet=10.77.240
port=51821
conf=/etc/wireguard/$iface.conf
profiles=/etc/wireguard/zetavnc-clients
endpoint=${ZETA_VPN_ENDPOINT:-zetavnc.zeetasi.my.id}
uid=${ZETA_VPN_USER_ID:-}
[[ $endpoint =~ ^([a-zA-Z0-9-]+\.)+[a-zA-Z0-9-]+$ ]] || fail 'Endpoint VPN harus berupa domain atau IPv4.'
[[ -z $uid || $uid =~ ^[1-9][0-9]{0,8}$ ]] || fail 'ZETA_VPN_USER_ID harus berupa ID pelanggan.'
[[ -f .env ]] || fail '.env tidak ditemukan.'
if ! command -v wg >/dev/null; then
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y wireguard-tools
fi
exec 8>/run/lock/zetavnc-wireguard.lock
flock -n 8 || fail 'Setup VPN lain sedang berjalan.'
if grep -Eq '^[[:blank:]]*(export[[:blank:]]+)?VNC_VPN_' .env; then
  grep -Fxq "VNC_VPN_INTERFACE=$iface" .env &&
    grep -Fxq "VNC_VPN_ADDRESS=$address" .env &&
    grep -Fxq "VNC_VPN_HOST=$address" .env ||
      fail 'Konfigurasi VPN lama terdeteksi; tidak ditimpa.'
fi
LC_ALL=C ufw status | grep -Fxq 'Status: active' || fail 'Aktifkan UFW sesuai panduan ZetaVNC terlebih dahulu.'
install -d -m 0700 /etc/wireguard "$profiles"
if [[ -e $conf ]]; then
  head -n 1 "$conf" | grep -Fxq '# Managed by ZetaVNC' || fail "$conf sudah dipakai."
else
  if ip link show dev "$iface" >/dev/null 2>&1; then fail "Interface $iface sudah dipakai."; fi
  [[ -z $(ip -4 route show exact "$subnet.0/24") ]] || fail 'Subnet VPN sudah dipakai.'
  [[ -z $(ss -Hlun "sport = :$port") ]] || fail "Port UDP $port sudah dipakai."
  printf '# Managed by ZetaVNC\n[Interface]\nAddress = %s/24\nListenPort = %s\nPrivateKey = %s\n' "$address" "$port" "$(wg genkey)" > "$conf"
fi
# Restrict peers to the VNC listener and prevent forwarding to other networks.
ufw route prepend deny in on "$iface"
ufw prepend deny in on "$iface"
ufw prepend deny in to "$address" port 5900:5999 proto tcp
ufw prepend allow in on "$iface" from "$subnet.0/24" to "$address" port 5900:5999 proto tcp
ufw allow "$port/udp"
systemctl enable --now "wg-quick@$iface.service"
[[ $(wg show "$iface" listen-port) == "$port" ]] || fail 'WireGuard belum siap.'
ip -4 -o addr show dev "$iface" | awk '{print $4}' | grep -Fxq "$address/24" || fail 'Alamat WireGuard tidak sesuai.'
install -d -m 0755 /etc/systemd/system/zetavnc.service.d
printf '[Unit]\nAfter=wg-quick@%s.service\n' "$iface" > /etc/systemd/system/zetavnc.service.d/wireguard.conf
systemctl daemon-reload
if ! grep -Fxq "VNC_VPN_INTERFACE=$iface" .env; then
  printf '\nVNC_VPN_INTERFACE=%s\nVNC_VPN_ADDRESS=%s\nVNC_VPN_HOST=%s\nVNC_VPN_PORT_START=5900\nVNC_VPN_PORT_END=5999\n' "$iface" "$address" "$address" >> .env
fi
echo "WireGuard aktif di $endpoint:$port/UDP."
if [[ -z $uid ]]; then
  if { true </dev/tty; } 2>/dev/null; then
    read -rp 'ID pelanggan untuk profil pertama (Enter untuk lewati): ' uid </dev/tty || uid=
  fi
fi
[[ -n $uid ]] || exit 0
[[ $uid =~ ^[1-9][0-9]{0,8}$ ]] || fail 'ID pelanggan tidak valid.'
db() {
  runuser -u zetavnc -- psql -XAtq -v ON_ERROR_STOP=1 -d zetavnc -h /var/run/postgresql -U zetavnc -c "$1"
}
current=$(db "select coalesce(host(vpn_ip),'none') from users where id=$uid and not suspended")
[[ -n $current ]] || fail 'Pelanggan tidak ditemukan atau tidak aktif.'
profile=$profiles/pelanggan-$uid.conf
if [[ -f $profile ]]; then
  client=$(awk '/^Address = / { sub(/\/32$/, "", $3); print $3 }' "$profile")
  [[ $client =~ ^10\.77\.240\.[0-9]{1,3}$ ]] || fail 'Profil pelanggan rusak.'
  client_pub=$(awk '/^PrivateKey = / { print $3 }' "$profile" | wg pubkey)
  grep -Fxq "PublicKey = $client_pub" "$conf" || fail 'Profil pelanggan tidak terdaftar di server.'
else
  [[ $current == none ]] || fail 'Pelanggan sudah punya alamat VPN, tidak diubah.'
  client=
  for ((n=2; n<=254; n++)); do
    candidate=$subnet.$n
    if ! grep -Fxq "AllowedIPs = $candidate/32" "$conf" &&
       [[ -z $(db "select id from users where vpn_ip='$candidate'::inet") ]]; then
      client=$candidate
      break
    fi
  done
  [[ -n $client ]] || fail 'Alamat VPN habis.'
  key=$(wg genkey)
  client_pub=$(printf '%s\n' "$key" | wg pubkey)
  server_pub=$(wg show "$iface" public-key)
  pending=$(mktemp "$profiles/.new.XXXXXX")
  printf '[Interface]\nPrivateKey = %s\nAddress = %s/32\n\n[Peer]\nPublicKey = %s\nAllowedIPs = %s/32\nEndpoint = %s:%s\nPersistentKeepalive = 25\n' "$key" "$client" "$server_pub" "$address" "$endpoint" "$port" > "$pending"
  printf '\n[Peer]\nPublicKey = %s\nAllowedIPs = %s/32\n' "$client_pub" "$client" >> "$conf"
  mv -T "$pending" "$profile"
fi
wg set "$iface" peer "$client_pub" allowed-ips "$client/32"
[[ $(db "update users set vpn_ip='$client'::inet where id=$uid and not suspended and (vpn_ip is null or vpn_ip='$client'::inet) returning id") == "$uid" ]] ||
  fail 'Alamat VPN tidak bisa dikaitkan dengan akun.'
echo "Profil pelanggan #$uid: $profile (rahasia; kirim hanya ke pemilik akun)."
