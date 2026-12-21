#!/bin/bash
set -euo pipefail
tmp=$(mktemp -d)
export PGDATABASE=zeta_rust_test_inplace_${BASHPID}_$RANDOM
unset PGUSER PGHOST PGSERVICE PGOPTIONS DATABASE_URL PGPORT
createdb "$PGDATABASE"
pid=
trap 'if [[ -n $pid ]]; then kill "$pid" || true; fi; dropdb --force "$PGDATABASE"; rm -rf "$tmp"' EXIT
if [[ $# == 1 ]]; then
    tar xzf "$1" -C "$tmp"
    bin="$tmp/zetavnc-port"
else
    bin=server/target/debug/zetavnc-port
fi
mkdir "$tmp/base" "$tmp/add"
cp database/migrations/0[012]* database/migrations/030* "$tmp/base/"
cp database/migrations/03[134]* "$tmp/add/"
"$bin" migrate "$tmp/base"
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
insert into users(name,email,email_verified_at) values ('Existing','old@example.test',now());
insert into tokens(token,uid,expires) values(encode(sha256(repeat('a',64)::bytea),'hex'),1,now()+interval '1 day');
insert into subscriptions(uid,expires,slots,name) values(1,now()+interval '1 day',1,'Existing');
insert into invoices(id,uid,kind,gateway,method,livemode,fee_bearer,plan,status) values(gen_random_uuid(),1,'topup','fintar','qris_v2',true,'customer','{"price":5678}','PAID');
insert into wallet_entries(id,uid,kind,amount,balance_after,note,invoice) select gen_random_uuid(),1,'topup',5678,5678,'probe',id from invoices;
SQL
snapshot(){
    pg_dump -a -t users -t tokens -t subscriptions -t wallet_entries -t invoices | sed '/^\\/d'
}
snapshot > "$tmp/before"
"$bin" migrate "$tmp/add"
"$bin" migrate "$tmp/add"
snapshot > "$tmp/after"
cmp "$tmp/before" "$tmp/after"
export PORT=$((30000+RANDOM)) ADMIN_HOST=admin.example.test
export WEB_HOST=127.0.0.1:$PORT ZETA_EXISTING_DB=$PGDATABASE ZETA_PROBE=1 FINTAR_SANDBOX=1
export FINTAR_API_KEY=ft_test_123456789012345678901234567890 FINTAR_WEBHOOK_SECRET_TEST=example
"$bin" upgrade &
pid=$!
curl -fsS --retry 4 --retry-connrefused "http://$WEB_HOST/api/health" | grep -q porting
curl -fsS "http://$WEB_HOST/masuk" >/dev/null
curl -fsS "http://$WEB_HOST/" >/dev/null
token=$(printf '%064d' 0 | tr 0 a)
[[ $(curl -sS -o /dev/null -w '%{http_code}' -H "Cookie: customer=$token" "http://$WEB_HOST/akun") == 200 ]]
echo "PASS 030 + additive migrations twice, original rows and Rust smoke"
