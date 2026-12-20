#!/usr/bin/env bash
# Compatibility check against a disposable peer-authenticated database.
set -euo pipefail
cd "$(dirname "$0")/.."
binary=$(realpath "${1:-server/target/debug/zetavnc-port}")
test -x "$binary"
export PGDATABASE="zeta_rust_test_${BASHPID}_$RANDOM"
export DATABASE_URL="postgresql://$(id -un)@localhost/$PGDATABASE?host=/var/run/postgresql"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
createdb "$PGDATABASE"
trap 'dropdb "$PGDATABASE"; rm -rf "$work"' EXIT

export ADMIN_EMAIL=rust-admin@example.test
export ADMIN_PASSWORD=Rust-admin-fixture-only
"$binary" migrate database/migrations
expected=$(find database/migrations -maxdepth 1 -name '*.sql' | wc -l)
test "$(psql -XAtc 'select count(*) from migrations')" -eq "$expected"
first=$(psql -XAtc 'select hash from admins')
"$binary" migrate database/migrations
test "$(psql -XAtc 'select hash from admins')" = "$first"
PSQL_HASH="$first" node --input-type=module - <<'JS'
import argon2 from "argon2";
if (!await argon2.verify(process.env.PSQL_HASH, process.env.ADMIN_PASSWORD)) process.exit(1);
JS
unset ADMIN_PASSWORD
node backend/src/setup.js
test "$(psql -XAtc 'select count(*) from migrations')" -eq "$expected"
test "$(psql -XAtc 'select hash from admins')" = "$first"
printf 'create table rollback_probe(id integer);\n' >"$work/first.sql"
printf 'ini bukan SQL;\n' >"$work/second.sql"
if "$binary" migrate "$work" 2>/dev/null; then
  echo 'Migrasi tidak valid seharusnya gagal.' >&2
  exit 1
fi
test "$(psql -XAtc "select to_regclass('rollback_probe') is null")" = t
test "$(psql -XAtc 'select count(*) from migrations')" -eq "$expected"
echo 'Migrasi Rust idempoten, rollback atomik, dan kompatibel dengan Node.'
