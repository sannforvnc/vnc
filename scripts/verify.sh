#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-2}"
if [[ ${1:-} == sandbox ]]; then export CARGO_NET_OFFLINE=true; fi
for f in scripts/{install,update,vps-selftest,package-rust}.sh; do bash -n "$f"; done
python3 -m py_compile scripts/{ops,probe,vps_checks}.py
python3 tests/rust-install-preflight.py
python3 tests/live-emulator-probe.py
manifest=server/Cargo.toml
cargo fmt --manifest-path "$manifest" --check
cargo clippy --manifest-path "$manifest" --all-targets --locked -- -D warnings
cargo test --manifest-path "$manifest" --locked
cargo build --manifest-path "$manifest" --locked
export PGDATABASE="zeta_rust_test_${BASHPID}_$RANDOM"
unset PGHOST PGUSER PGPORT DATABASE_URL PGOPTIONS PGSERVICE
createdb "$PGDATABASE"
tmp=$(mktemp -d)
trap 'dropdb --if-exists "$PGDATABASE"; rm -rf "$tmp"' EXIT
bin=server/target/debug/zetavnc-port
mkdir "$tmp/sql"
cp database/migrations/0[012]*.sql database/migrations/030*.sql "$tmp/sql/"
export ADMIN_EMAIL=admin@example.test ADMIN_PASSWORD="$(openssl rand -hex 20)"
"$bin" migrate "$tmp/sql"
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
insert into users(name,email,hash,email_verified_at) select 'José & Co.','user@example.test',hash,now() from admins;
insert into invoices(id,uid,kind,gateway,method,livemode,fee_bearer,plan,status) values(gen_random_uuid(),1,'topup','fintar','qris_v2',false,'customer','{"price":5678}','EXPIRED');
SQL
archive=$(bash scripts/recovery.sh backup "$tmp")
if bash scripts/recovery.sh restore "$archive" 2>/dev/null; then
  echo 'Pemulihan harus menolak target yang ada.' >&2
  exit 1
fi
dropdb "$PGDATABASE"
cp "$archive" "$tmp/rusak"
cp "$archive.sha256" "$tmp/rusak.sha256"
echo x >> "$tmp/rusak"
if bash scripts/recovery.sh restore "$tmp/rusak" 2>/dev/null; then
  echo 'Arsip rusak diterima.' >&2
  exit 1
fi
bash scripts/recovery.sh restore "$archive"
"$bin" migrate database/migrations
"$bin" migrate database/migrations
psql -Xq -v ON_ERROR_STOP=1 -f scripts/rust-only.sql
psql -Xq -v ON_ERROR_STOP=1 -f scripts/rust-only.sql
cargo test --manifest-path "$manifest" --locked google_customer -- --ignored
case ${1:-full} in
  sandbox) bash tests/rollout.sh; ZETA_SCREENS=1 python3 tests/portal.py ;;
  --local) python3 tests/portal.py ;;
  full) python3 tests/portal.py; bash tests/slot-recovery.sh; bash scripts/vps-selftest.sh ;;
  *) exit 2 ;;
esac
