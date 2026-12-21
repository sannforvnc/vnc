#!/bin/bash
# Dedicated Rust installation only. Releases are trusted, checksum-pinned tarballs.
set -euo pipefail
root=/opt/zeta-rust
conf=/etc/zeta-rust
db=zeta_rust_test_site
[[ $EUID == 0 && -f $conf/site.env ]]
if grep -qx PGDATABASE=zeta_rust_site "$conf/site.env"; then db=zeta_rust_site; fi
exec 9>"$root/lock"
flock -n 9
WEB_HOST=$(sed -n 's/^WEB_HOST=//p' "$conf/site.env")
[[ $WEB_HOST =~ ^[a-z0-9.-]+$ ]]
[[ $1 =~ ^[0-9]+$ && $2 =~ ^[a-f0-9]{64}$ ]]
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 3 -H 'Accept: application/octet-stream' "https://api.github.com/repos/sannforvnc/vnc/releases/assets/$1" -o "$tmp/release"
echo "$2  $tmp/release" | sha256sum -c -
new=$(mktemp -d "$root/releases/build.XXXXXXXX")
chmod 755 "$new"
tar --no-same-owner -xzf "$tmp/release" -C "$new"
cd "$new"
[[ -x zetavnc-port && -f server/assets/site.css ]]
old=$(readlink -f "$root/current" || true)
port=3341
if [[ -f $root/current/port ]]; then
  prior=$(cat "$root/current/port")
  [[ $prior == 3341 || $prior == 3342 ]]
  if [[ $prior == 3341 ]]; then port=3342; fi
  # Only accept releases declaring all prior migrations byte-identical.
  for file in "$old"/database/migrations/*.sql; do cmp "$file" "database/migrations/${file##*/}"; done
  for file in database/migrations/*.sql; do
    [[ -f "$old/$file" ]] || { echo "Migrasi baru perlu pemeriksaan kompatibilitas"; exit 1; }
  done
fi
echo "$port" > port
unit=zeta-rust@$port
route="$conf/proxy.inc"
cp "$route" "$tmp/previous"
runuser -u zrust -- env PGDATABASE="$db" bash scripts/recovery.sh backup "$root/backups"
runuser -u zrust -- env PGDATABASE="$db" ./zetavnc-port migrate database/migrations
if [[ -f scripts/rust-only.sql ]]; then
  runuser -u zrust -- psql -Xq -v ON_ERROR_STOP=1 -d "$db" < scripts/rust-only.sql
fi
switch(){
  ln -s "$1" "$root/next.$$"
  mv -Tf "$root/next.$$" "$root/$2"
}
rollback(){
  trap - ERR
  set +e
  cp "$tmp/previous" "$route"
  cp "$tmp/previous" "$conf/hook.inc"
  nginx -t && systemctl reload nginx
  systemctl disable --now "$unit"
  if [[ -n ${prior:-} ]]; then
    switch "$old" current
    systemctl enable --now "zeta-rust@$prior"
  fi
  echo "Rollback $unit" >&2
  exit 1
}
trap rollback ERR
switch "$new" "$port"
systemctl enable --now "$unit"
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 "http://127.0.0.1:$port/api/health" >/dev/null
curl -fsS -H "Host: $WEB_HOST" "http://127.0.0.1:$port/" | grep 'ZetaVNC' >/dev/null
echo "proxy_pass http://127.0.0.1:$port;" > "$route.new"
cp "$route.new" "$conf/hook.inc"
nginx -t
systemctl reload nginx
if [[ -z ${prior:-} ]]; then
  systemctl enable --now zeta-ops.timer
  bash scripts/vps-selftest.sh
fi
mv "$route.new" "$route"
nginx -t
systemctl reload nginx
curl -fsS --resolve "$WEB_HOST:443:127.0.0.1" "https://$WEB_HOST/api/health" | grep '"ok":1' >/dev/null
switch "$new" current
if [[ -n ${prior:-} ]]; then systemctl disable --now "zeta-rust@$prior"; fi
trap - ERR
echo "Aktif: $port"
