#!/usr/bin/env bash
# Rust ingress against a disposable local database and a simulated Fintar response.
set -euo pipefail
cd "$(dirname "$0")/.."
binary=$(realpath "${1:-server/target/debug/zetavnc-port}")
test -x "$binary"
export PGDATABASE="zeta_rust_test_${BASHPID}_$RANDOM"
export PGHOST=/var/run/postgresql PGPORT=5432 PGUSER="$(id -un)"
export DATABASE_URL="postgresql://$PGUSER@localhost/$PGDATABASE?host=$PGHOST"
unset ADMIN_EMAIL ADMIN_PASSWORD
createdb "$PGDATABASE"
trap 'dropdb "$PGDATABASE"' EXIT
"$binary" migrate database/migrations
node tests/rust-fintar.mjs "$binary"
node tests/rust-fintar-poll.mjs "$binary"
node tests/rust-sessions.mjs "$binary"
