#!/usr/bin/env bash
set -euo pipefail
[[ ${PGDATABASE:-} == zeta_rust_test_* ]]
id=$(cat /proc/sys/kernel/random/uuid)
pg(){ psql -XAtq -v ON_ERROR_STOP=1 -c "$1"; }
container=$(docker run -d --name "zeta-$id" --network none --user 12001 --cap-drop=ALL --read-only --pull=never --entrypoint sleep zetavnc 120)
pid=
cleanup(){
  if [[ -n $pid ]]; then kill "$pid" || true; wait "$pid" || true; fi
  docker rm -f "$container" >/dev/null
}
trap cleanup EXIT
pg "insert into emulator_instances(id,uid,state,started) values
('$id',1,'Online',now()-interval '3 minutes'),
(gen_random_uuid(),1,'Starting',now()-interval '3 minutes'),
(gen_random_uuid(),1,'Starting',now())"
boot(){
  env PORT=0 WEB_HOST=web.example.test ADMIN_HOST=admin.example.test FINTAR_SANDBOX=0 "${ZETA_BIN:-server/target/debug/zetavnc-port}" portal &
  pid=$!
  for _ in {1..80}; do
    kill -0 "$pid"
    if [[ $(pg "select count(*) from emulator_instances where ended is null") == "$1" ]]; then
      kill "$pid"
      wait "$pid" || true
      pid=
      return
    fi
    sleep .1
  done
  echo "Jumlah slot belum sesuai, harapan $1" >&2
  exit 1
}
boot 2
[[ $(pg "select count(*) from emulator_instances where id='$id' and ended is null") == 1 ]]
docker kill "$container" >/dev/null
boot 1
[[ $(pg "select count(*) from emulator_instances where ended is null and state='Starting'") == 1 ]]
echo 'Rekonsiliasi slot Docker lulus (proses simulasi).'
docker run --rm --network none --read-only --cap-drop=ALL --memory=512m --cpus=1 --pids-limit=128 --entrypoint id zetavnc -u
