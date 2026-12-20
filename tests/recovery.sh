#!/bin/bash
# Database lokal uji saja; seperti backend/test.js gunakan skema sementara.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
[[ ! -e .env && -z ${DATABASE_URL:-} ]] || exit 1
work=$(mktemp -d)
schema="restore_${BASHPID}_$RANDOM"
export PGOPTIONS="-c search_path=$schema"
db() { psql -X -v ON_ERROR_STOP=1 -d zetavnc "$@"; }
db -c "create schema $schema"
trap 'db -qc "drop schema if exists $schema cascade" 2>/dev/null; rm -rf "$work"' EXIT
npm run db
cp .env.example "$work/config"
check() { node deployment/scripts/check-restore.mjs "$work/config" "$@"; }
if check; then exit 1; fi
node --input-type=module - "$work/config" <<'JS'
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { pool, query } from './backend/src/db.js';
import { seal } from './backend/src/vps/crypto.js';
process.env.VPS_SECRET_KEY = randomBytes(32).toString('base64');
appendFileSync(process.argv[2], '\nVPS_SECRET_KEY='+process.env.VPS_SECRET_KEY+'\n');
await query("insert into admins(email,hash) values('owner@example.test','disabled')");
await query("insert into factors(owner,secret) values('admin:1',$1)",[seal('fixture','admin:1')]);
await pool.end();
JS
check
pg_dump -Fc --no-owner -n "$schema" -f "$work/db.dump" zetavnc
pg_restore --list "$work/db.dump" >/dev/null
db -qc "drop schema $schema cascade" 2>/dev/null
pg_restore --single-transaction --no-owner --no-acl -d zetavnc <"$work/db.dump"
npm run db
check --database
printf 'VPS_SECRET_KEY=%s\n' "$(openssl rand -base64 32)" >>"$work/config"
if check --database; then exit 1; fi
echo 'Uji pemulihan selesai.'
