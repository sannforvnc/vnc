#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
binary=server/target/x86_64-unknown-linux-musl/debug/zetavnc-port
strip -o "$tmp/player" "$binary"
mkdir -p "$tmp/server/assets"
cp -r server/assets/{player.css,player.js,novnc} "$tmp/server/assets/"
tar -C "$tmp" -czf "$tmp/package" player server
hash=$(sha256sum "$tmp/package" | cut -d' ' -f1)
sed "s/@HASH@/$hash/" scripts/player-update.sh.in >"$1"
base64 "$tmp/package" >>"$1"
