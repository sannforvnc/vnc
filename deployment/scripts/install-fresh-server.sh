#!/usr/bin/env bash
# Jalankan via sudo bash -s -- <commit> <IP publik> dari terminal interaktif.
set -euo pipefail
umask 077
set +x
source /etc/os-release
[[ $EUID == 0 && $ID == ubuntu && $VERSION_ID == 22.04 ]] || { echo 'Gunakan VPS kosong Ubuntu 22.04 sebagai root.' >&2; exit 1; }
revision=${1:-}
public_ip=${2:-}
[[ $revision =~ ^[0-9a-f]{40}$ ]] || { echo 'Commit rilis tidak valid.' >&2; exit 1; }
[[ -t 0 || -r /dev/tty ]] || { echo 'Gunakan terminal SSH interaktif.' >&2; exit 1; }
[[ ! -e /opt/zetavnc && ! -L /opt/zetavnc && ! -e /etc/systemd/system/zetavnc.service && ! -e /etc/nginx/sites-available/zetavnc ]] || { echo 'Instalasi sudah ada; hentikan dan periksa data sebelum melanjutkan.' >&2; exit 1; }
if getent passwd zetavnc >/dev/null || getent group zetavnc >/dev/null || command -v psql >/dev/null; then
  echo 'Akun layanan atau PostgreSQL sudah ada. Periksa mesin sebelum pemasangan; tidak ada yang dihapus.' >&2
  exit 1
fi
read -r -p 'Port SSH yang sedang dipakai untuk koneksi ini: ' ssh_port </dev/tty
[[ $ssh_port =~ ^[1-9][0-9]{0,4}$ ]] && ((ssh_port <= 65535)) || { echo 'Port SSH tidak valid.' >&2; exit 1; }
ss -H -lntp "sport = :$ssh_port" | grep -Eq 'sshd|systemd' &&
  /usr/sbin/sshd -T 2>/dev/null | grep -qx "port $ssh_port" || { echo 'Port SSH tidak terdeteksi. Periksa port sebelum melanjutkan.' >&2; exit 1; }
python3 - "$public_ip" <<'PY'
import ipaddress, socket, sys
try:
    expected = ipaddress.IPv4Address(sys.argv[1])
    if not expected.is_global:
        raise ValueError()
    for name in ('zetavnc.zeetasi.cloud', 'admin.zeetasi.cloud', 'vnc.zeetasi.cloud'):
        addresses = {ipaddress.ip_address(x[4][0]) for x in socket.getaddrinfo(name, None, 0, socket.SOCK_STREAM)}
        if addresses != {expected}:
            raise ValueError(name)
except (OSError, ValueError) as error:
    print('DNS belum sesuai. Pastikan ketiga domain DNS-only ke IP VPS dan hapus AAAA yang tidak dipakai.', file=sys.stderr)
    sys.exit(1)
PY

timedatectl set-ntp true
for ((attempt=0; attempt<30; attempt++)); do
  [[ $(timedatectl show -p NTPSynchronized --value) == yes ]] && break
  sleep 2
done
[[ $(timedatectl show -p NTPSynchronized --value) == yes ]] || { echo 'Jam server belum sinkron. Periksa NTP, lalu coba lagi.' >&2; exit 1; }
if ! command -v git >/dev/null; then
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y git ca-certificates
fi
# The systemd service runs as zetavnc; checkout and build assets must be readable.
# Secret files are created separately by install.sh with restricted permissions.
umask 022
git clone --no-checkout --single-branch --branch coderabbit/fix-package-activation/6ac1678d https://github.com/sannforvnc/vnc.git /opt/zetavnc
git -C /opt/zetavnc cat-file -e "$revision^{commit}" || { echo 'Commit tidak ditemukan pada branch. Periksa rilis.' >&2; exit 1; }
git -C /opt/zetavnc checkout -B coderabbit/fix-package-activation/6ac1678d "$revision"
echo 'Pasang Node dan layanan. Siapkan kata sandi admin dan API key SMTP2GO. Siapkan API key dan signing secret Fintar jika ingin langsung mengaktifkan pembayaran.'
echo 'Viewer publik akan diaktifkan pada vnc.zeetasi.cloud. Koneksi RealVNC publik tidak terenkripsi.'
export SSH_PORT="$ssh_port"
exec bash /opt/zetavnc/deployment/scripts/install.sh --update-vnc-public
