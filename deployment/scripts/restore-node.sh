# Dipanggil dari install.sh --restore saja, pada VPS kosong.
backup=/root/zetavnc-recovery

stop_restore() {
  echo "Pemulihan dihentikan: $1" >&2
  exit 1
}

recovery_preflight() {
  [[ ${SSH_PORT:-} =~ ^[1-9][0-9]{0,4}$ ]] && ((SSH_PORT <= 65535)) &&
    ss -Hlnpt "sport = :$SSH_PORT" | grep -q sshd ||
    stop_restore 'Isi SSH_PORT sesuai port sshd yang aktif.'
  [[ ! -e .restore-pending && ! -e .env && ! -L .env && ! -e storage && ! -L storage &&
     ! -e /etc/systemd/system/zetavnc.service && ! -e /etc/nginx/sites-available/zetavnc ]] ||
    stop_restore 'Gunakan instalasi kosong; data tidak akan ditimpa.'
  [[ -d $backup && ! -L $backup && $(stat -c %u:%a "$backup") == 0:700 ]] ||
    stop_restore 'Siapkan /root/zetavnc-recovery milik root, izin 0700.'
  for file in .env db.dump; do
    [[ -f $backup/$file && -s $backup/$file && ! -L $backup/$file ]] ||
      stop_restore "Berkas $file belum siap."
  done
  [[ -d $backup/storage && ! -L $backup/storage ]] || stop_restore 'Periksa storage.'
  local other
  other=$(find "$backup/storage" ! -type f ! -type d -print -quit)
  [[ -z $other ]] || stop_restore 'Storage hanya boleh berisi direktori dan berkas biasa.'
  timedatectl set-ntp true
  unset GATEWAY_API_KEY CALLBACK_SECRET ADMIN_PASSWORD DATABASE_URL
}

recovery_stage() {
  [[ $(timedatectl show -p NTPSynchronized --value) == yes ]] ||
    stop_restore 'Jam belum sinkron. Periksa NTP.'
  node deployment/scripts/check-restore.mjs "$backup/.env"
  pg_restore --list "$backup/db.dump" >/dev/null
  local exists
  exists=$(runuser -u postgres -- psql -XAtqc "select 1 from pg_database where datname='zetavnc'")
  [[ -z $exists ]] || stop_restore 'Database zetavnc sudah ada.'
  touch .restore-pending
}

recovery_import() {
  runuser -u postgres -- createdb -O zetavnc zetavnc
  runuser -u zetavnc -- pg_restore --single-transaction --no-owner --no-acl -d zetavnc <"$backup/db.dump" 2>/dev/null ||
    stop_restore 'pg_restore gagal. Periksa versi PostgreSQL dan integritas dump.'
  install -o root -g zetavnc -m640 "$backup/.env" .env
  install -d -o zetavnc -g zetavnc -m700 storage
  cp -R -- "$backup/storage/." storage/
  chown -R zetavnc:zetavnc storage
  chmod -R u+rwX,go-rwx storage
}

recovery_verify() {
  runuser -u zetavnc -- node deployment/scripts/check-restore.mjs .env --database
  runuser -u zetavnc -- psql -X -v ON_ERROR_STOP=1 -d zetavnc -c "copy (
    select id,status,created from invoices where gateway='zetapay'
    and status in ('CREATING','UNKNOWN','PENDING') order by created
  ) to stdout with csv header" >"$backup/pending-$(date -u +%Y%m%dT%H%M%SZ).csv"
  echo 'Periksa data, pekerja VPS, sesi region dan invoice di direktori pemulihan sebelum layanan dimulai.'
  read -r -p 'Ketik LANJUT untuk mengaktifkan layanan: ' choice </dev/tty
  [[ $choice == LANJUT ]] || stop_restore 'Layanan belum dimulai.'
  rm .restore-pending
}
