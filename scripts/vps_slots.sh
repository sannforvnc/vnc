#!/bin/bash
set -euo pipefail
export PGDATABASE=zeta_rust_test_probe_$(openssl rand -hex 8)
bin="$PWD/zetavnc-port"
runuser -u postgres -- createdb -O "${ZETA_DB_ROLE:-zrust}" "$PGDATABASE"
trap 'runuser -u postgres -- dropdb --force "$PGDATABASE"' EXIT
runuser -u "${ZETA_DB_ROLE:-zrust}" -- env PGDATABASE="$PGDATABASE" "$bin" migrate database/migrations
runuser -u "${ZETA_DB_ROLE:-zrust}" -- psql -d "$PGDATABASE" -v ON_ERROR_STOP=1 <<'SQL'
insert into users(name,email,email_verified_at) values('Probe','probe@example.test',now());
insert into subscriptions(uid,expires,slots,name) values(1,now()+interval '1 day',1,'Probe');
SQL
runuser -u "${ZETA_DB_ROLE:-zrust}" -G docker -- env PGDATABASE="$PGDATABASE" ZETA_BIN="$bin" bash tests/slot-recovery.sh
