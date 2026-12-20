#!/bin/bash
# Bundle the Rust HTTP tests and a local-only emulator probe for an existing VPS.
set -euo pipefail
cd "$(dirname "$0")/.."
bin=${1:-server/target/release/zetavnc-port}
out=${2:-zeta-sample.sh}
# Ubuntu 22.04 ships glibc 2.35. Refuse a host-built binary that would
# fail on the VPS even if it works in the build sandbox.
max_glibc=$(objdump -T "$bin" | sed -n 's/.*(GLIBC_\([0-9.]*\)).*/\1/p' | sort -V | tail -1)
if [[ -n $max_glibc && $(printf '%s\n' 2.35 "$max_glibc" | sort -V | tail -1) != 2.35 ]]; then
  echo "Binary memerlukan glibc $max_glibc; build di Ubuntu 22.04." >&2
  exit 1
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/server/target/debug" "$tmp/database" "$tmp/tests"
strip -o "$tmp/server/target/debug/zetavnc-port" "$bin"
cp -r server/assets "$tmp/server/"
cp -r database/migrations "$tmp/database/"
cp tests/portal.py "$tmp/tests/"
cp game/Orbit.jar "$tmp/"
tar -C "$tmp" -czf "$tmp.tar.gz" server database tests Orbit.jar
mv "$tmp.tar.gz" "$tmp/data"
sed "s/@HASH@/$(sha256sum "$tmp/data" | cut -d' ' -f1)/" scripts/sample.sh.in >"$out"
base64 "$tmp/data" >>"$out"
chmod 700 "$out"
sha256sum "$out"
