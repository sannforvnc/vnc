<!-- coderabbit-ai-generated:v1 -->

# Instalasi ZetaVNC

## Pengembangan

Siapkan Node 24, PostgreSQL lokal, Java JDK 17, Ant, curl, unzip dan Docker dengan cgroup CPU, memory, pids. Port 3000 harus bebas. PostgreSQL menggunakan socket `/var/run/postgresql` dan nama pengguna OS (atau `DATABASE_URL` server). Gunakan akun PostgreSQL non-superuser pemilik database `zetavnc`. Untuk instalasi baru, administrator PostgreSQL dapat membuat role login yang sama dengan akun OS dan menjalankan `createdb -O NAMA_ROLE zetavnc`.

```bash
npm ci
export ADMIN_HOST=localhost:3000
read -rsp 'Kata sandi pertama: ' ADMIN_PASSWORD
export ADMIN_PASSWORD
npm run db
unset ADMIN_PASSWORD
bash deployment/scripts/emulator.sh
bash game/build.sh
node --env-file-if-exists=.env backend/src/orbit.js
npm test
npm run build
npm start
```

`npm run db` menerapkan migrasi berurutan dalam transaksi. Admin pertama menggunakan `ADMIN_EMAIL` atau admin@zeetasi.my.id dan kata sandi minimal 12 karakter. Menjalankan ulang tidak mengganti kata sandi yang ada. Akses pelanggan di http://127.0.0.1:3000 dan admin di http://localhost:3000/login. Proses Node memerlukan akses Docker untuk emulator. Uji otomatis menggunakan schema PostgreSQL sementara dan memerlukan izin CREATE pada database uji. Gunakan database terpisah. Tanpa Docker, portal dapat dibangun dan dijalankan; pemutaran memerlukan image zetavnc.

## VPS

Target server baru Ubuntu 22.04, systemd. Pastikan kedua nama domain mengarah ke VPS dan trafik TCP 80/443 diterima. Pastikan port SSH benar, tentukan SSH_PORT bila bukan 22. Tinjau aturan UFW yang sudah ada. Salin checkout bersih ke `/opt/zetavnc`, milik root serta dapat dibaca akun layanan. Jalankan `sudo bash deployment/scripts/install.sh` secara interaktif. Skrip mengaktifkan Nginx, Certbot, UFW dan systemd. Skrip mempertahankan `.env`, unit dan vhost yang sudah ada. Periksa perbedaannya saat update. Atur `.env` milik root:zetavnc 0640; lihat `.env.example` dan panduan API. Jalankan `deployment/scripts/restart.sh` sesudah perubahan.

`start.sh`, `stop.sh`, `restart.sh` mengontrol unit API. Hentikan sesi dari portal sebelum perawatan karena kontainer Docker bisa terus berjalan saat API berhenti. `update.sh` digunakan setelah sumber baru disalin, melakukan backup, npm ci, build, migrasi, restart dan health check. Bangun ulang image terpisah jika runtime berubah. `uninstall.sh` menonaktifkan layanan serta tautan Nginx dan mempertahankan data. `health-check.sh` memeriksa database melalui API dan mencoba kontainer dengan batas sumber daya.

## Cadangan

Jalankan `sudo -u zetavnc deployment/scripts/backup.sh` untuk dump PostgreSQL lokal. Unit timer menjalankan dump tiap pukul 02:00 waktu server. Pengaturan opsional `BACKUP_DIR` untuk volume eksternal terpasang dan `RETENTION_DAYS` untuk menghapus dump yang melewati retensi. Tanpa nilai ini dump lama dipertahankan. Atur variabel pada unit pencadangan. Tombol admin memerlukan database lokal standar dan direktori `storage/backups` dapat ditulis. Riwayat portal menampilkan pekerjaan yang dimulai dari portal.

Untuk mengembalikan data, jalankan `deployment/scripts/restore.sh /lokasi/arsip.dump zetavnc_recovery` dengan akun berhak membuat database. Skrip hanya menerima database baru. Periksa pemilik, hak dan isi hasil restore sebelum berpindah konfigurasi. Dump mencakup JAR, JAD, metadata, akun, preset dan snapshot RMS tersimpan. Cadangkan volume Docker aktif serta konfigurasi `.env`, Nginx dan systemd secara terpisah. Nonaktifkan token lama sebelum membuka layanan hasil pemulihan.
