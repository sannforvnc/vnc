#!/usr/bin/env bash
# Jalankan sebagai pemilik basis data lokal. Tidak menimpa DB atau arsip.
set -euo pipefail
umask 077
unset PGHOST PGHOSTADDR PGSERVICE PGOPTIONS
export PGHOST=/var/run/postgresql
db=${PGDATABASE:-zetavnc}
[[ $db =~ ^[a-z][a-z0-9_]{0,62}$ && $# == 2 ]] || {
  echo 'Gunakan: recovery.sh backup DIREKTORI atau recovery.sh restore ARSIP.dump' >&2
  exit 2
}
case $1 in
  backup)
    mkdir -p -- "$2"
    stage=$(mktemp -d -- "$2/.partial.XXXXXXXX")
    trap 'rm -rf -- "$stage"' EXIT
    pg_dump -Fc -f "$stage/db.dump" "$db"
    pg_restore --list "$stage/db.dump" >/dev/null
    (cd -- "$stage" && sha256sum db.dump > db.dump.sha256)
    target="$2/$db-$(date -u +%Y%m%dT%H%M%SZ)-${stage##*.}"
    mv -T -- "$stage" "$target"
    echo "$target/db.dump"
    ;;
  restore)
    [[ -f $2 && -f $2.sha256 ]] || { echo 'Arsip atau checksum tidak ada.' >&2; exit 1; }
    read -r expected _ < "$2.sha256"
    [[ $expected =~ ^[a-f0-9]{64}$ && $(sha256sum < "$2") == "$expected  -" ]] ||
      { echo 'Checksum cadangan tidak cocok.' >&2; exit 1; }
    # createdb menolak nama yang sudah ada. Semua perubahan DB dalam satu transaksi.
    createdb -T template0 "$db"
    if ! pg_restore --single-transaction --no-owner --no-privileges -d "$db" -- "$2"; then
      echo 'Pemulihan gagal. Periksa database baru yang kosong.' >&2
      exit 1
    fi
    echo "Pemulihan selesai: $db"
    ;;
  *) exit 2 ;;
esac
