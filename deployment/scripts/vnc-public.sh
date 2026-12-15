#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ $EUID == 0 && -f .env ]] || exit 1
# Parse data without sourcing .env as shell code. Validate before changing UFW.
read -r host first last < <(node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {publicVncConfig} from './backend/src/external-vnc.js';
const env=parseEnv(readFileSync('.env','utf8'));
env.VNC_PUBLIC_HOST=process.env.VNC_PUBLIC_HOST||env.VNC_PUBLIC_HOST||'zetavnc.zeetasi.my.id';
const {host,first,last}=publicVncConfig(env);
console.log(host,first,last);
JS
)
ufw allow "$first:$last/tcp" comment 'ZetaVNC public Viewer'
tmp=$(mktemp .env.vnc.XXXXXX)
trap 'rm -f "$tmp"' EXIT
sed -E '/^[[:space:]]*(export[[:space:]]+)?(VNC_EXTERNAL_MODE|VNC_PUBLIC_HOST)[[:space:]]*=/d' .env >"$tmp"
if [[ -s $tmp && -n $(tail -c 1 "$tmp") ]]; then echo >>"$tmp"; fi
printf 'VNC_EXTERNAL_MODE=public\nVNC_PUBLIC_HOST=%s\n' "$host" >>"$tmp"
chown --reference=.env "$tmp"
chmod --reference=.env "$tmp"
mv "$tmp" .env
echo "VNC publik tanpa enkripsi: $host TCP $first-$last. Gunakan DNS langsung ke VPS."
