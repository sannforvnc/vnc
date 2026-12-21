#!/bin/bash
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export work PATH="$work/bin:$PATH"
mkdir -p "$work"/{bin,conf,root/releases,stage/server/assets,stage/database/migrations}
mkdir "$work/stage/scripts"
echo '[[ ! -f "$work/gatefail" ]]' > "$work/stage/scripts/vps-selftest.sh"
cp scripts/rust-only.sql "$work/stage/scripts/"
echo WEB_HOST=demo.example.test > "$work/conf/site.env"
echo 'return 503;' > "$work/conf/proxy.inc"
touch "$work/stage/server/assets/site.css" "$work/stage/zetavnc-port"
chmod +x "$work/stage/zetavnc-port"
echo 'select 1;' > "$work/stage/database/migrations/test.sql"
tar czf "$work/data" -C "$work/stage" .
hash=$(sha256sum < "$work/data" | cut -c1-64)
sed -e "s@^root=.*@root=$work/root@" -e "s@^conf=.*@conf=$work/conf@" -e 's/\$EUID == 0/1 == 1/' scripts/update.sh > "$work/test"
cat > "$work/bin/mock" <<'MOCK'
#!/bin/bash
echo "${0##*/} $*" >> "$work/events"
case ${0##*/} in
 curl)
  case "$*" in
    *github.com*) cp "$work/data" "${!#}" ;;
    *--resolve*) [[ ! -f $work/fail ]] || exit 22; echo '{"ok":1}' ;;
    *) echo ZetaVNC ;;
  esac ;;
 runuser|nginx|systemctl) exit 0 ;;
esac
MOCK
chmod +x "$work/bin/mock"
for cmd in curl runuser nginx systemctl; do ln -s mock "$work/bin/$cmd"; done
if bash "$work/test" 1 "$(printf '%064d' 0)" >/dev/null 2>&1; then exit 1; fi
[[ ! -e $work/root/current ]]
touch "$work/gatefail"
if bash "$work/test" 1 "$hash" >/dev/null 2>&1; then exit 1; fi
grep -q 'return 503' "$work/conf/proxy.inc"
[[ ! -e $work/root/current ]]
rm "$work/gatefail"
bash "$work/test" 1 "$hash"
first=$(readlink "$work/root/current")
touch "$work/fail"
if bash "$work/test" 2 "$hash" >/dev/null 2>&1; then exit 1; fi
[[ $(readlink "$work/root/current") == "$first" ]]
grep -q ':3341;' "$work/conf/proxy.inc"
grep -q 'disable --now zeta-rust@3342' "$work/events"
rm "$work/fail"
bash "$work/test" 2 "$hash"
grep -q ':3342;' "$work/conf/proxy.inc"
[[ $(readlink "$work/root/current") != "$first" ]]
grep -q 'psql -Xq -v ON_ERROR_STOP=1' "$work/events"
grep -q 'recovery.sh backup' "$work/events"
echo 'PASS update, checksum & rollback (mock)'
