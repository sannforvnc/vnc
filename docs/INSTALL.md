<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:95d1bda187fa79463ffbd2067506f91fef9b88cc835223d0b0f74999d05bf913 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:a4047abf2dabd1ba7ce397a425c62f432049f2260c010b9cd2bdac8f37ca5f09 -->

# Instalasi ZetaVNC

## VPS Cloud dan perlindungan origin

Instalasi baru membuat `VPS_SECRET_KEY` acak. Untuk instalasi lama jalankan `sudo bash deployment/scripts/cloud-key.sh` dari `/opt/zetavnc` setelah update, lalu `sudo systemctl restart zetavnc`. Skrip menambah kunci yang belum ada dan tidak mengganti kunci lama. Cadangkan kunci di luar VPS, terpisah dari dump. Jika memulihkan data lama, kembalikan kunci yang sesuai, jangan buat pengganti. `VPS_KEY_ID` default `v1`. Token provider diinput lewat admin. QRIS memakai `GATEWAY_API_KEY` yang sama dengan top up.

Jalankan `npm ci`, `npm run db`, `npm run build` dan mulai ulang aplikasi bila memperbarui secara manual. Node 24, OpenSSL dan PostgreSQL diperlukan. Worker pembayaran dan VPS berjalan di proses web. Penjualan VPS nonaktif secara bawaan; lihat [ADMIN](ADMIN.md). Untuk HTTPS, WebSocket, DNS-only Viewer, Turnstile dan timer firewall baca [panduan Cloudflare](CLOUDFLARE.md) sebelum mengaktifkan proxy. Skrip update tidak mengganti virtual host dan sertifikat lama.

Sediakan `age` dan pasang **kunci publik** penerima di `/etc/zetavnc/backup.agepub` (dapat dibaca pengguna layanan) agar backup portal, timer dan update memakai `.dump.age`. Tanpa berkas itu cadangan bawaan tetap berupa dump biasa. Simpan identitas privat di tempat terpisah. Untuk memulihkan ke database baru gunakan `BACKUP_IDENTITY_FILE=/lokasi/identitas bash deployment/scripts/restore.sh /lokasi/backup.dump.age nama_db_baru` sebagai operator PostgreSQL yang berhak membuat database. Dump lama tetap bisa dipulihkan. Uji restore sebelum mengandalkan backup.

<!-- /coderabbit-ai-generated:v1 -->

## Viewer langsung dan tampilan

Default tetap WireGuard bila dikonfigurasi, selain itu off. Untuk mengaktifkan mode publik **tanpa enkripsi**, siapkan A record DNS langsung ke VPS utama (tanpa proxy HTTP/CDN). Simpan progres, hentikan sesi aktif lalu jalankan `sudo env VNC_PUBLIC_HOST=vnc.example.org bash install.sh --update-vnc-public` dari checkout utama dengan nama DNS sendiri. Skrip memvalidasi host, menambahkan aturan UFW TCP dan menyetel `.env`. Tanpa override host, skrip memakai host tersimpan atau `zetavnc.zeetasi.my.id`. Izinkan rentang yang sama di firewall penyedia. Worker tidak memerlukan port masuk baru. Unit systemd sudah mendukung listener ini.

`VNC_EXTERNAL_MODE=off|vpn|public`; `VNC_PUBLIC_BIND=0.0.0.0` (atau `::` pada host dual-stack); `VNC_PUBLIC_PORT_START=25000`, `VNC_PUBLIC_PORT_END=25099`. Pilih 1024–65535, maksimum 1000 port, minimal MAX_INSTANCES dan rencanakan juga sesi regional. Untuk menonaktifkan, ganti mode, restart zetavnc dan cabut hanya aturan UFW yang dibuat untuk rentang tersebut. Jangan membuka port 5900, 5901 atau 6080 kontainer.

Gunakan Git, Java 17, Ant dan `bash deployment/scripts/emulator.sh` untuk membangun ulang dari sumber. Uji setelah build dengan `bash tests/agent-test.sh` serta `bash tests/connector-test.sh` (Linux, sudo unshare, Python 3, Xvfb dan xauth). Build web tetap `npm run build`, tanpa dependensi UI tambahan. Pilihan terang/gelap/tema akun dan efek Hemat disimpan per perangkat di Pengaturan atau Administrasi. Otomatis mengikuti sistem dan mematikan blur pada perangkat ≤4 inti atau ≤2 GiB bila dilaporkan browser.

<!-- /coderabbit-ai-generated:v1 -->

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

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b476d7276473ec665615ff365028decdd64c752975251404710d420af65baec2 -->

## Instalasi sekali jalan

Untuk VPS Ubuntu 22.04, arahkan DNS `zetavnc.zeetasi.my.id` dan `admin.zeetasi.my.id` ke IP VPS, pastikan port 80, 443 dan SSH dapat diakses, dan hubungkan terminal SSH interaktif. Tempel satu baris ini:

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:543d44e41e513e07549d09a93ef548e319b0555010b20aca4d42e0902ccc100d -->

```bash
sudo apt-get update && sudo apt-get install -y curl && bash -o pipefail -c 'curl -fsSL --retry 2 https://raw.githubusercontent.com/sannforvnc/vnc/HEAD/install.sh | sudo bash'
```

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:77716beba89e69212ba84be64fe41c31fe0a6df19413dca60b62bbf300b3d2ca -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8ef342d658ab1a14ded6ff2768756d9087b1e45f5cf525bb7a886810b2fe3d9b -->

URL di atas menggunakan `HEAD`, yaitu branch default repositori. URL yang memakai `/main/` saat ini akan menghasilkan 404 karena branch `main` belum tersedia. Jika URL raw tidak dapat diakses, jalankan alternatif berbasis Git ini dari terminal interaktif:

<!-- /coderabbit-ai-generated:v1 -->

```bash
sudo apt-get update && sudo apt-get install -y git && bash -c 'd=$(mktemp -d) && git clone --depth 1 --branch coderabbit/zetavnc-j2me-rental-platform/b3a08e2c https://github.com/sannforvnc/vnc.git "$d/src" && sudo bash "$d/src/install.sh"'
```

Skrip meminta API key gateway dan kata sandi admin pertama minimal 12 karakter; input tidak ditampilkan.

<!-- /coderabbit-ai-generated:v1 --> Masukkan kunci hanya di terminal VPS, bukan di chat. Setelah itu skrip mengunduh kode, membuat `.env`, menginstal paket, PostgreSQL, emulator, Nginx, HTTPS dan service, mengatur UFW, dan menjalankan health check. Akun admin awal adalah `admin@zeetasi.my.id`. Pembayaran memerlukan QRIS dan pemantauan transaksi yang siap pada gateway. Callback tidak wajib.

Jika SSH menggunakan port selain 22, ganti `sudo bash` pada baris di atas dengan `sudo env SSH_PORT=PORT_SSH_ANDA bash` dan masukkan port yang benar. Skrip mengaktifkan UFW, jadi pastikan aturan SSH sesuai sebelum menjalankannya. Instalasi penuh pada Ubuntu 22.04 dan pembayaran merchant nyata masih perlu diuji pada VPS target.

Jika `/opt/zetavnc` sudah ada, bootstrap memeriksa origin, branch dan perubahan lokal. Ketika ada pembaruan, skrip mencadangkan database sebelum fast-forward dan menghentikan proses bila backup atau pemeriksaan gagal. Konfigurasi `.env` yang sudah berisi API key tetap dipakai. Perubahan lokal dan riwayat yang tidak bisa fast-forward tidak ditimpa.

## VPS

Target server baru Ubuntu 22.04, systemd.

<!-- /coderabbit-ai-generated:v1 --> Pastikan kedua nama domain mengarah ke VPS dan trafik TCP 80/443 diterima. Pastikan port SSH benar, tentukan SSH_PORT bila bukan 22. Tinjau aturan UFW yang sudah ada. Salin checkout bersih ke `/opt/zetavnc`, milik root serta dapat dibaca akun layanan. Jalankan `sudo bash deployment/scripts/install.sh` secara interaktif. Skrip mengaktifkan Nginx, Certbot, UFW dan systemd. Skrip mempertahankan `.env`, unit dan vhost yang sudah ada. Periksa perbedaannya saat update. Atur `.env` milik root:zetavnc 0640; lihat `.env.example` dan panduan API. Jalankan `deployment/scripts/restart.sh` sesudah perubahan.

`start.sh`, `stop.sh`, `restart.sh` mengontrol unit API. Hentikan sesi dari portal sebelum perawatan karena kontainer Docker bisa terus berjalan saat API berhenti. `update.sh` digunakan setelah sumber baru disalin, melakukan backup, npm ci, build, migrasi, restart dan health check. Bangun ulang image terpisah jika runtime berubah. `uninstall.sh` menonaktifkan layanan serta tautan Nginx dan mempertahankan data. `health-check.sh` memeriksa database melalui API dan mencoba kontainer dengan batas sumber daya.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:33dbb2dd585f9d9bfd641342e3101d52f4ed2ae90ddeaf24b00e883d3ed3c0ec -->

## Pengaturan `.env` dan ZetaPay

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:739e5cf140f99b82dff666616d7b339921b326124c2b5b9777f81959e500b00b -->

Installer membuat `/opt/zetavnc/.env` jika belum ada serta mengisi API key yang dimasukkan secara interaktif. Jika perlu mengganti konfigurasi setelah instalasi, gunakan `sudo nano /opt/zetavnc/.env`:

<!-- /coderabbit-ai-generated:v1 -->

```dotenv
NODE_ENV=production
ADMIN_HOST=admin.zeetasi.my.id
ADMIN_EMAIL=admin@zeetasi.my.id
MAX_INSTANCES=5
PORT=3000
BIND=127.0.0.1
GATEWAY_API_KEY=ISI_API_KEY_GATEWAY
```

Ganti `ISI_API_KEY_GATEWAY` dengan API key yang diperoleh dari pengelola gateway. `ADMIN_HOST` harus cocok dengan domain admin pada Nginx; `ADMIN_EMAIL` digunakan saat pembuatan admin pertama. Password admin dimasukkan saat installer meminta, bukan ditaruh di `.env`. `MAX_INSTANCES` membatasi jumlah instance, `PORT` dan `BIND` adalah alamat internal API. PostgreSQL lokal memakai socket dan akun Linux `zetavnc`; `DATABASE_URL` hanya diperlukan bila memakai konfigurasi database lain. Jangan mengirim isi `.env` kepada pihak lain. Pastikan pemilik `root:zetavnc` dan izin `0640`, lalu jalankan `sudo systemctl restart zetavnc`.

ZetaVNC memeriksa pembayaran otomatis menggunakan API key. `CALLBACK_SECRET` tidak diperlukan. Jika gateway Anda menyediakan dan ingin menggunakan webhook tambahan, lihat [API](API.md). Gateway juga harus dikonfigurasi agar dapat memantau mutasi QRIS. Status dan error gateway harus diperiksa pada layanan gateway; jangan menganggap API key saja mengaktifkan QRIS yang belum disiapkan di sana.

Untuk update dari branch tugas yang sudah di-clone ke `/opt/zetavnc`, lakukan backup terlebih dahulu, lalu `sudo git -C /opt/zetavnc pull --ff-only` dan `cd /opt/zetavnc && sudo bash deployment/scripts/update.sh`. Skrip update menjalankan backup lagi, membangun ulang aplikasi, menerapkan migrasi dan me-restart layanan. Setelah update, periksa `sudo systemctl status zetavnc` serta log melalui `sudo journalctl -u zetavnc -n 100 --no-pager`.

## Cadangan

<!-- /coderabbit-ai-generated:v1 -->

Jalankan `sudo -u zetavnc deployment/scripts/backup.sh` untuk dump PostgreSQL lokal. Unit timer menjalankan dump tiap pukul 02:00 waktu server. Pengaturan opsional `BACKUP_DIR` untuk volume eksternal terpasang dan `RETENTION_DAYS` untuk menghapus dump yang melewati retensi. Tanpa nilai ini dump lama dipertahankan. Atur variabel pada unit pencadangan. Tombol admin memerlukan database lokal standar dan direktori `storage/backups` dapat ditulis. Riwayat portal menampilkan pekerjaan yang dimulai dari portal.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:438db3742618b9deceb3af9ad5df75e1a60bcbf8b5b352e07e0bd375c60b39e0 -->

Untuk mengembalikan data, jalankan `deployment/scripts/restore.sh /lokasi/arsip.dump zetavnc_recovery` dengan akun berhak membuat database. Skrip hanya menerima database baru. Periksa pemilik, hak dan isi hasil restore sebelum berpindah konfigurasi. Dump mencakup JAR, JAD, metadata, akun, preset dan snapshot RMS tersimpan. Cadangkan volume Docker aktif serta konfigurasi `.env`, Nginx dan systemd secara terpisah. Nonaktifkan token lama sebelum membuka layanan hasil pemulihan.

## Update satu perintah untuk VPS yang sudah terpasang

Jalankan di terminal SSH Ubuntu 22.04 jika ZetaVNC sudah terpasang di `/opt/zetavnc` dengan database PostgreSQL bawaan. Simpan kemajuan permainan dan hentikan sesi yang aktif sebelum update karena service akan dimulai ulang.

```bash
bash -o pipefail -c 'curl -fsSL --retry 2 https://raw.githubusercontent.com/sannforvnc/vnc/HEAD/install.sh | sudo bash -s -- --update'
```

Mode update mengambil kode dari branch ZetaVNC, menolak perubahan lokal pada file yang dilacak Git dan riwayat yang tidak bisa fast-forward, membuat backup PostgreSQL di `storage/backups`, menjalankan build dan migrasi, lalu memulai ulang service dan memeriksa kesehatan. Akun, invoice, paket, saldo dan konfigurasi `.env` dipertahankan. Untuk koneksi PostgreSQL khusus, buat backup dan jalankan migrasi secara manual. Jika update gagal, periksa pesan terminal dan `sudo journalctl -u zetavnc -n 100 --no-pager`.

<!-- /coderabbit-ai-generated:v1 -->
