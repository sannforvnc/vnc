#!/usr/bin/env bash
# One disposable offline emulator, using the already-installed image.
set -euo pipefail
umask 077

for command in docker curl sha256sum tar openssl timeout awk; do
  if ! command -v "$command" >/dev/null; then
    echo "GAGAL: $command belum tersedia." >&2
    exit 1
  fi
done

if ! timeout 10 docker info >/dev/null 2>&1; then
  echo 'GAGAL: Docker tidak dapat diakses.' >&2
  exit 1
fi
if [[ $(timeout 10 docker info --format '{{.MemoryLimit}} {{.CPUCfsQuota}} {{.PidsLimit}}') != 'true true true' ]]; then
  echo 'DITUNDA: pembatasan memori, CPU, atau jumlah proses Docker tidak tersedia.' >&2
  exit 1
fi
if ! timeout 10 docker image inspect zetavnc >/dev/null 2>&1; then
  echo 'GAGAL: image lokal zetavnc tidak ditemukan.' >&2
  exit 1
fi
if ! awk '/^MemAvailable:/ {found=1; exit !($2>=1048576)} END {if (!found) exit 1}' /proc/meminfo; then
  echo 'DITUNDA: memori tersedia kurang dari 1 GiB.' >&2
  exit 1
fi

work=$(mktemp -d)
cid=
runner=
finished=0
cleanup() {
  local result=$?
  trap - EXIT
  if [[ -n $cid ]] && ! timeout 10 docker rm -f "$cid" >/dev/null 2>&1; then
    echo "GAGAL: hapus kontainer uji $cid secara manual." >&2
    result=1
  fi
  if [[ -n $runner ]]; then
    kill "$runner" 2>/dev/null || true
    wait "$runner" 2>/dev/null || true
  fi
  rm -rf -- "$work"
  if [[ $result == 0 && $finished == 1 ]]; then
    echo 'LULUS: emulator uji berjalan dan VNC merespons.'
    echo 'Tes ini hanya memeriksa emulator offline; pembayaran dan sesi pelanggan belum diuji.'
  fi
  exit "$result"
}
trap cleanup EXIT

echo 'Mengunduh game uji...'
curl -fsSL --retry 2 -H 'Accept: application/octet-stream' \
  https://api.github.com/repos/sannforvnc/vnc/releases/assets/913779675 -o "$work/release.tar.gz"
echo "1276be8a3d5b3af4edbdb0a2da524234785213409a5fe65bc795e5a101cff141  $work/release.tar.gz" | sha256sum -c - >/dev/null
tar -xOzf "$work/release.tar.gz" ./game/Orbit.jar > "$work/Orbit.jar"
[[ -s $work/Orbit.jar ]] || { echo 'GAGAL: game uji kosong.' >&2; exit 1; }

name="zeta-probe-$(openssl rand -hex 16)"
created=$(timeout 30 docker create --name "$name" -i --network none --user 12001:12001 \
  --cap-drop ALL --read-only --security-opt=no-new-privileges \
  --memory=512m --cpus=0.5 --pids-limit=128 \
  --tmpfs /tmp:size=64m,mode=1777 --tmpfs /save:size=16m,uid=12001,gid=12001 \
  zetavnc 240 320)
if [[ ! $created =~ ^[0-9a-f]{12,64}$ ]]; then
  echo "GAGAL: ID kontainer uji tidak valid; periksa kontainer $name." >&2
  exit 1
fi
cid=$created

{ openssl rand -hex 4; cat "$work/Orbit.jar"; } | docker start -ai "$cid" >"$work/container.log" 2>&1 &
runner=$!
for ((attempt=0; attempt<60; attempt++)); do
  if ! kill -0 "$runner" 2>/dev/null; then
    echo 'GAGAL: emulator uji berhenti saat dimulai.' >&2
    exit 1
  fi
  if timeout 3 docker exec "$cid" bash -c \
    'grep -qx java /proc/[0-9]*/comm && read -rt 2 banner </dev/tcp/127.0.0.1/5900 && [[ $banner == RFB* ]]' \
    >/dev/null 2>&1; then
    finished=1
    exit 0
  fi
  sleep 1
done
echo 'GAGAL: emulator uji tidak siap dalam 60 detik.' >&2
exit 1
