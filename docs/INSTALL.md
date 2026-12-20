<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:95d1bda187fa79463ffbd2067506f91fef9b88cc835223d0b0f74999d05bf913 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:a4047abf2dabd1ba7ce397a425c62f432049f2260c010b9cd2bdac8f37ca5f09 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:554324c15a9ee0a3cde26bdbbca5ba1625309a2458ef8a10d30ca0785e318de9 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:c4f7c354002123369e1327552ff47613931b2f0213a4752bde0a9d78398bbcc4 -->

# Instalasi ZetaVNC

## Pembaruan gerbang region

Perbarui portal dahulu, lalu worker saat kosong. Gunakan update-task-release.sh dengan SHA rilis yang diterbitkan. Skrip mengunci pembuatan sesi selama pemeriksaan dan batal bila sesi masih aktif. Pastikan migrasi 026 sudah masuk, image zetavnc dibangun ulang dan worker memakai rilis yang sama. Node 24, Linux dengan /proc dan /dev/shm yang dapat ditulis diperlukan. Cek [Region](REGIONS.md) sebelum menambahkan DNS dan [pengukuran](BENCHMARK.md) sebelum menaikkan kapasitas.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:505eb15d339d94c45944390d57d9fd53e783d57ca4722532575f2bda02b8b999 -->

**Migrasi instalasi lama:** gunakan [pindah domain](DOMAIN.md) saat tidak ada sesi aktif. Jangan pakai update biasa untuk migrasi. Siapkan [SMTP2GO](SMTP2GO.md) dan [Google](FIREBASE.md) terlebih dahulu. Untuk [pemulihan VPS](RECOVERY.md), gunakan mode --restore. Installer biasa meminta kunci Fintar opsional, sandi awal dan kunci SMTP2GO secara tersembunyi. Untuk kunci SMTP2GO saja tersedia --smtp2go-key-file atau variabel SMTP2GO_API_KEY. Gunakan --force hanya untuk menimpa nilai Firebase. ADMIN_HOST wajib; login admin lama tidak diganti oleh perubahan DNS.

<!-- /coderabbit-ai-generated:v1 -->

Build manual: ekspor VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID dan VITE_FIREBASE_APP_ID sebelum npm run build (Vite memakai root frontend/). Untuk nilai publik bawaan jalankan `set -a; source deployment/defaults/firebase.env; set +a`. Saat runtime setel juga FIREBASE_PROJECT_ID. Jangan menjalankan .env sebagai skrip shell. Untuk pengembangan, gunakan kunci dan penerima uji; tanpa SMTP2GO, email akan tetap mengantre.

<!-- /coderabbit-ai-generated:v1 -->

## VPS Cloud dan perlindungan origin

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:a28a738fbfac5dc8229cf47048f6cea25fbe72c01c017862cd2e6430bfb92fbb -->

Instalasi baru membuat `VPS_SECRET_KEY` acak. Untuk instalasi lama jalankan `sudo bash deployment/scripts/cloud-key.sh` dari `/opt/zetavnc` setelah update, lalu `sudo systemctl restart zetavnc`. Skrip menambah kunci yang belum ada dan tidak mengganti kunci lama. Cadangkan kunci di luar VPS, terpisah dari dump. Jika memulihkan data lama, kembalikan kunci yang sesuai, jangan buat pengganti. `VPS_KEY_ID` default `v1`. Token provider diinput lewat admin. Saat pemulihan, biarkan kunci gateway lama kosong.

<!-- /coderabbit-ai-generated:v1 -->

Jalankan `npm ci`, `npm run db`, `npm run build` dan mulai ulang aplikasi bila memperbarui secara manual. Node 24, OpenSSL dan PostgreSQL diperlukan. Worker pembayaran dan VPS berjalan di proses web. Penjualan VPS nonaktif secara bawaan; lihat [ADMIN](ADMIN.md). Untuk HTTPS, WebSocket, DNS-only Viewer, Turnstile dan timer firewall baca [panduan Cloudflare](CLOUDFLARE.md) sebelum mengaktifkan proxy. Skrip update tidak mengganti virtual host dan sertifikat lama.

Sediakan `age` dan pasang **kunci publik** penerima di `/etc/zetavnc/backup.agepub` (dapat dibaca pengguna layanan) agar backup portal, timer dan update memakai `.dump.age`. Tanpa berkas itu cadangan bawaan tetap berupa dump biasa. Simpan identitas privat di tempat terpisah. Untuk memulihkan ke database baru gunakan `BACKUP_IDENTITY_FILE=/lokasi/identitas bash deployment/scripts/restore.sh /lokasi/backup.dump.age nama_db_baru` sebagai operator PostgreSQL yang berhak membuat database. Dump lama tetap bisa dipulihkan. Uji restore sebelum mengandalkan backup.

<!-- /coderabbit-ai-generated:v1 -->

## Viewer langsung dan tampilan

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:c72e311f3237db0d85bd08ce126d695abfe7f1b4e74fca203cfaf023f69ce825 -->

Default tetap WireGuard bila dikonfigurasi, selain itu off. Untuk mengaktifkan mode publik **tanpa enkripsi**, siapkan A record DNS langsung ke VPS utama (tanpa proxy HTTP/CDN). Simpan progres, hentikan sesi aktif lalu jalankan `sudo env VNC_PUBLIC_HOST=vnc.example.org bash install.sh --update-vnc-public` dari checkout utama dengan nama DNS sendiri. Skrip memvalidasi host, menambahkan aturan UFW TCP dan menyetel `.env`. Tanpa override host, skrip memakai VNC_PUBLIC_HOST yang sudah disetel (wajib). Izinkan rentang yang sama di firewall penyedia. Worker tidak memerlukan port masuk baru. Unit systemd sudah mendukung listener ini.

<!-- /coderabbit-ai-generated:v1 -->

`VNC_EXTERNAL_MODE=off|vpn|public`; `VNC_PUBLIC_BIND=0.0.0.0` (atau `::` pada host dual-stack); `VNC_PUBLIC_PORT_START=25000`, `VNC_PUBLIC_PORT_END=25099`. Pilih 1024–65535, maksimum 1000 port, minimal MAX_INSTANCES dan rencanakan juga sesi regional. Untuk menonaktifkan, ganti mode, restart zetavnc dan cabut hanya aturan UFW yang dibuat untuk rentang tersebut. Jangan membuka port 5900, 5901 atau 6080 kontainer.

Gunakan Git, Java 17, Ant dan `bash deployment/scripts/emulator.sh` untuk membangun ulang dari sumber. Uji setelah build dengan `bash tests/agent-test.sh` serta `bash tests/connector-test.sh` (Linux, sudo unshare, Python 3, Xvfb dan xauth). Build web tetap `npm run build`, tanpa dependensi UI tambahan. Pilihan terang/gelap/tema akun dan efek Hemat disimpan per perangkat di Pengaturan atau Administrasi. Otomatis mengikuti sistem dan mematikan blur pada perangkat ≤4 inti atau ≤2 GiB bila dilaporkan browser.

<!-- /coderabbit-ai-generated:v1 -->

## Pengembangan

Siapkan Node 24, PostgreSQL lokal, Java JDK 17, Ant, curl, unzip dan Docker dengan cgroup CPU, memory, pids. Port 3000 harus bebas. PostgreSQL menggunakan socket `/var/run/postgresql` dan nama pengguna OS (atau `DATABASE_URL` server). Gunakan akun PostgreSQL non-superuser pemilik database `zetavnc`. Untuk instalasi baru, administrator PostgreSQL dapat membuat role login yang sama dengan akun OS dan menjalankan `createdb -O NAMA_ROLE zetavnc`.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:c587a63d95cf2a159b0634915b55c602cde2a938704e88cab0b0cf305f1dc6bb -->

```bash
npm ci
export ADMIN_HOST=localhost:3000 ADMIN_EMAIL=admin@example.test PUBLIC_URL=http://127.0.0.1:3000 MAIL_DOMAIN=example.test
export EMAIL_PEPPER=$(openssl rand -hex 32)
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

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8a23dd694b33acee534c67226da4498ee5476066274c795c62f50d83f6b8347f -->

`npm run db` menerapkan migrasi berurutan dalam transaksi. Admin pertama menggunakan `ADMIN_EMAIL` (wajib saat membuat akun) dan kata sandi minimal 12 karakter. Menjalankan ulang tidak mengganti kata sandi yang ada. Akses pelanggan di http://127.0.0.1:3000 dan admin di http://localhost:3000/login. Proses Node memerlukan akses Docker untuk emulator. Uji otomatis menggunakan schema PostgreSQL sementara dan memerlukan izin CREATE pada database uji. Gunakan database terpisah. Tanpa Docker, portal dapat dibangun dan dijalankan; pemutaran memerlukan image zetavnc.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b476d7276473ec665615ff365028decdd64c752975251404710d420af65baec2 -->

## Instalasi sekali jalan

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:5113bfab420d7aab40b058e6b2ab44b34fc1c3a33310cbfa78f23f29fee11b62 -->

Untuk VPS Ubuntu 22.04, arahkan DNS `zetavnc.zeetasi.cloud` dan `admin.zeetasi.cloud` ke IP VPS, pastikan port 80, 443 dan SSH dapat diakses, dan hubungkan terminal SSH interaktif. Tempel satu baris ini:

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:543d44e41e513e07549d09a93ef548e319b0555010b20aca4d42e0902ccc100d -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:a68c6d38122eb97c623c52c9019e06d24703cfc0b0fe9009825ffa4260d7f4b3 -->

```bash
sudo apt-get update && sudo apt-get install -y curl && bash -o pipefail -c 'curl -fsSL --retry 2 https://raw.githubusercontent.com/sannforvnc/vnc/coderabbit/fix-package-activation/6ac1678d/install.sh | sudo bash'
```

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:77716beba89e69212ba84be64fe41c31fe0a6df19413dca60b62bbf300b3d2ca -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8ef342d658ab1a14ded6ff2768756d9087b1e45f5cf525bb7a886810b2fe3d9b -->

URL di atas menggunakan `HEAD`, yaitu branch default repositori. URL yang memakai `/main/` saat ini akan menghasilkan 404 karena branch `main` belum tersedia. Jika URL raw tidak dapat diakses, jalankan alternatif berbasis Git ini dari terminal interaktif:

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b7e056897df4a8aef34a4bb641f58c6de5d263980a5df176dd7af604d4d0d652 -->

```bash
sudo apt-get update && sudo apt-get install -y git && bash -c 'd=$(mktemp -d) && git clone --depth 1 --branch coderabbit/fix-package-activation/6ac1678d https://github.com/sannforvnc/vnc.git "$d/src" && sudo bash "$d/src/install.sh"'
```

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:c543b3a356e4e0c3ceff1edfc4a0b44bff2c8b79dd6c51ccaab55ef85eebccdd -->

Skrip meminta API key Fintar opsional dan kata sandi admin pertama minimal 12 karakter; input tidak ditampilkan.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:d0325ef022467c1cffe7d8f653589993155b7a1fd46797e9a6e0bcd733ae704f -->

<!-- /coderabbit-ai-generated:v1 --> Masukkan kunci hanya di terminal VPS, bukan di chat. Setelah itu skrip mengunduh kode, membuat `.env`, menginstal paket, PostgreSQL, emulator, Nginx, HTTPS dan service, mengatur UFW, dan menjalankan health check. Akun admin awal adalah `admin@zeetasi.cloud`. Pembayaran memerlukan QRIS dan pemantauan transaksi yang siap pada gateway. Callback tidak wajib.

<!-- /coderabbit-ai-generated:v1 -->

Jika SSH menggunakan port selain 22, ganti `sudo bash` pada baris di atas dengan `sudo env SSH_PORT=PORT_SSH_ANDA bash` dan masukkan port yang benar. Skrip mengaktifkan UFW, jadi pastikan aturan SSH sesuai sebelum menjalankannya. Instalasi penuh pada Ubuntu 22.04 dan pembayaran merchant nyata masih perlu diuji pada VPS target.

Jika `/opt/zetavnc` sudah ada, bootstrap memeriksa origin, branch dan perubahan lokal. Ketika ada pembaruan, skrip mencadangkan database sebelum fast-forward dan menghentikan proses bila backup atau pemeriksaan gagal. Konfigurasi `.env` yang sudah berisi API key tetap dipakai. Perubahan lokal dan riwayat yang tidak bisa fast-forward tidak ditimpa.

## VPS

Target server baru Ubuntu 22.04, systemd.

<!-- /coderabbit-ai-generated:v1 --> Pastikan kedua nama domain mengarah ke VPS dan trafik TCP 80/443 diterima. Pastikan port SSH benar, tentukan SSH_PORT bila bukan 22. Tinjau aturan UFW yang sudah ada. Salin checkout bersih ke `/opt/zetavnc`, milik root serta dapat dibaca akun layanan. Jalankan `sudo bash deployment/scripts/install.sh` secara interaktif. Skrip mengaktifkan Nginx, Certbot, UFW dan systemd. Skrip mempertahankan `.env`, unit dan vhost yang sudah ada. Periksa perbedaannya saat update. Atur `.env` milik root:zetavnc 0640; lihat `.env.example` dan panduan API. Jalankan `deployment/scripts/restart.sh` sesudah perubahan.

`start.sh`, `stop.sh`, `restart.sh` mengontrol unit API. Hentikan sesi dari portal sebelum perawatan karena kontainer Docker bisa terus berjalan saat API berhenti. `update.sh` digunakan setelah sumber baru disalin, melakukan backup, npm ci, build, migrasi, restart dan health check. Bangun ulang image terpisah jika runtime berubah. `uninstall.sh` menonaktifkan layanan serta tautan Nginx dan mempertahankan data. `health-check.sh` memeriksa database melalui API dan mencoba kontainer dengan batas sumber daya.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:33dbb2dd585f9d9bfd641342e3101d52f4ed2ae90ddeaf24b00e883d3ed3c0ec -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:764e05734f7e985eaa99b5cd6a3067164777c4c815ee779e3d5829ab7d015f21 -->

## Pembayaran Fintar (opsional)

1. Buka [dokumentasi Fintar](https://fintar.id/docs) dan dashboard Developer, buat API key untuk mode yang dipilih. Selesaikan verifikasi KYC sebelum live. Pisahkan database, server, domain webhook dan key uji dari produksi: pembayaran simulasi juga mengaktifkan produk di database yang dihubungkan.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:4624a4e14584b58b8740c7032be91cd0477183a44afbc2b55c82cf67995f47b6 -->

2. Installer meminta key Fintar secara tersembunyi (Enter untuk lewati). Untuk instalasi lama, gunakan `sudoedit /opt/zetavnc/.env` sebelum update; kosongkan GATEWAY_API_KEY dan CALLBACK_SECRET saat pemulihan. Tetapkan FINTAR_API_KEY (awalan ft_test_ atau ft_live_), FINTAR_FEE_BEARER=customer atau merchant, FINTAR_VA_EXPIRES_MINUTES=1440 (1–1440). Jangan simpan key di VITE_ atau masukkan sebagai argumen shell.

<!-- /coderabbit-ai-generated:v1 -->
3. Di Developer daftarkan URL HTTPS publik `https://<domain>/api/fintar/webhook` pada mode yang sesuai. Pilih payment.paid, payment.expired, payment.failed. Salin signing secret ke FINTAR_WEBHOOK_SECRET_TEST untuk test atau FINTAR_WEBHOOK_SECRET untuk live. Secret keduanya berbeda. Perpindahan URL tidak mengganti secret. Saat rotasi, dua nilai v1 diterima selama masa transisi penyedia 24 jam; ganti secret server dalam waktu itu.
4. Pastikan waktu server sinkron dan Cloudflare tidak memberikan challenge JavaScript pada POST webhook. Jaga izin .env root:zetavnc 0640. Jalankan migrasi, build dan restart sesuai prosedur update saat tidak ada sesi AFK. Periksa metode di Pembayaran. Polling tetap berjalan bila webhook terlambat.
5. Di Sandbox, buat invoice QRIS v2 dan VA lalu gunakan token setelah /p/ dari checkout_url respons create di lingkungan uji privat (portal tidak menyimpan URL itu). Dari server uji POST ke `https://api.fintar.id/api/v1/checkout/{token}/simulate-payment` dengan JSON `{"outcome":"succeeded"}` atau `{"outcome":"expired"}`. Jangan mencatat URL atau token. Pastikan event muncul di dashboard, respons 200, status dan mutasi sesuai, pengiriman ulang tidak menggandakan saldo. QR/VA uji bukan alat pembayaran nyata. QRIS v1 diuji terpisah di ZetaPay.

## Pengaturan `.env` dan ZetaPay

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:739e5cf140f99b82dff666616d7b339921b326124c2b5b9777f81959e500b00b -->

Installer membuat `/opt/zetavnc/.env` jika belum ada serta mengisi API key yang dimasukkan secara interaktif. Jika perlu mengganti konfigurasi setelah instalasi, gunakan `sudo nano /opt/zetavnc/.env`:

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:ea4ef37ba85b81a88ebf6519e1a9215e6b3a265358917f94574d4085c463c8c2 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:d32e80340d1d16d21ac722e4d1c5bc6d573d32bdffd596a8f36b28a21023f8b8 -->

```dotenv
NODE_ENV=production
ADMIN_HOST=admin.zeetasi.cloud
PUBLIC_URL=https://zetavnc.zeetasi.cloud
MAIL_DOMAIN=zeetasi.cloud
VNC_PUBLIC_HOST=vnc.zeetasi.cloud
ADMIN_EMAIL=admin@zeetasi.cloud
MAX_INSTANCES=5
PORT=3000
BIND=127.0.0.1
FINTAR_API_KEY=
```

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:850241dab89e754080be3149e26fed9801399ff771969571d4a3cd71c30ac01b -->

`ADMIN_HOST` harus cocok dengan domain admin pada Nginx; `ADMIN_EMAIL` digunakan saat pembuatan admin pertama. Password admin dimasukkan saat installer meminta, bukan ditaruh di `.env`. `MAX_INSTANCES` membatasi jumlah instance, `PORT` dan `BIND` adalah alamat internal API. PostgreSQL lokal memakai socket dan akun Linux `zetavnc`; `DATABASE_URL` hanya diperlukan bila memakai konfigurasi database lain. Jangan mengirim isi `.env` kepada pihak lain. Pastikan pemilik `root:zetavnc` dan izin `0640`, lalu jalankan `sudo systemctl restart zetavnc`.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:d93c5586dc9d40e84cd2f4b7a2791b2e7d194af49cb698c0fd702e70f47cac97 -->

Gunakan webhook Fintar dan polling cadangan sesuai [API](API.md). Periksa invoice lama secara terpisah sesuai [panduan pemulihan](RECOVERY.md).

<!-- /coderabbit-ai-generated:v1 -->

Untuk update dari branch tugas yang sudah di-clone ke `/opt/zetavnc`, lakukan backup terlebih dahulu, lalu `sudo git -C /opt/zetavnc pull --ff-only` dan `cd /opt/zetavnc && sudo bash deployment/scripts/update.sh`. Skrip update menjalankan backup lagi, membangun ulang aplikasi, menerapkan migrasi dan me-restart layanan. Setelah update, periksa `sudo systemctl status zetavnc` serta log melalui `sudo journalctl -u zetavnc -n 100 --no-pager`.

## Cadangan

<!-- /coderabbit-ai-generated:v1 -->

Jalankan `sudo -u zetavnc deployment/scripts/backup.sh` untuk dump PostgreSQL lokal. Unit timer menjalankan dump tiap pukul 02:00 waktu server. Pengaturan opsional `BACKUP_DIR` untuk volume eksternal terpasang dan `RETENTION_DAYS` untuk menghapus dump yang melewati retensi. Tanpa nilai ini dump lama dipertahankan. Atur variabel pada unit pencadangan. Tombol admin memerlukan database lokal standar dan direktori `storage/backups` dapat ditulis. Riwayat portal menampilkan pekerjaan yang dimulai dari portal.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:438db3742618b9deceb3af9ad5df75e1a60bcbf8b5b352e07e0bd375c60b39e0 -->

Untuk mengembalikan data, jalankan `deployment/scripts/restore.sh /lokasi/arsip.dump zetavnc_recovery` dengan akun berhak membuat database. Skrip hanya menerima database baru. Periksa pemilik, hak dan isi hasil restore sebelum berpindah konfigurasi. Dump mencakup JAR, JAD, metadata, akun, preset dan snapshot RMS tersimpan. Cadangkan volume Docker aktif serta konfigurasi `.env`, Nginx dan systemd secara terpisah. Nonaktifkan token lama sebelum membuka layanan hasil pemulihan.

## Update satu perintah untuk VPS yang sudah terpasang

Jalankan di terminal SSH Ubuntu 22.04 jika ZetaVNC sudah terpasang di `/opt/zetavnc` dengan database PostgreSQL bawaan. Simpan kemajuan permainan dan hentikan sesi yang aktif sebelum update karena service akan dimulai ulang.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:5eee3dcd81f260a0cf83ef196fda71269e014d974236054ad9e0dd9d7fddc240 -->

```bash
bash -o pipefail -c 'curl -fsSL --retry 2 https://raw.githubusercontent.com/sannforvnc/vnc/coderabbit/fix-package-activation/6ac1678d/install.sh | sudo bash -s -- --update'
```

<!-- /coderabbit-ai-generated:v1 -->

Mode update mengambil kode dari branch ZetaVNC, menolak perubahan lokal pada file yang dilacak Git dan riwayat yang tidak bisa fast-forward, membuat backup PostgreSQL di `storage/backups`, menjalankan build dan migrasi, lalu memulai ulang service dan memeriksa kesehatan. Akun, invoice, paket, saldo dan konfigurasi `.env` dipertahankan. Untuk koneksi PostgreSQL khusus, buat backup dan jalankan migrasi secara manual. Jika update gagal, periksa pesan terminal dan `sudo journalctl -u zetavnc -n 100 --no-pager`.

<!-- /coderabbit-ai-generated:v1 -->
