<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:91d66b84ab9bd2bd17e7402847e1539a4d4ce788e121ac0d73cd313629debee7 -->

# Pemulihan ZetaVNC

## Fase 0 — database PostgreSQL tanpa Node

Server pengganti sudah dilaporkan aktif. Jangan instal ulang atau kosongkan database itu. Arahkan A ke 49.128.191.56 untuk zetavnc.zeetasi.cloud, admin.zeetasi.cloud dan vnc.zeetasi.cloud (Viewer DNS-only); hapus AAAA lama bila IPv6 tidak dipakai. Periksa NTP, SSH, TLS dan worker sesuai daftar di bawah.

Sebelum pembaruan dan secara berkala, jalankan dari checkout sebagai pemilik database lokal dengan hak membuat database latihan (atau lakukan restore di host latihan terpisah). Pilih volume privat yang cukup besar. Jangan memberi hak CREATEDB ke layanan web.

```bash
set -eu
archive=$(PGDATABASE=zetavnc bash scripts/recovery.sh backup /var/backups/zetavnc)
export PGDATABASE=zeta_drill_$(date -u +%Y%m%d%H%M%S)
bash scripts/recovery.sh restore "$archive"
psql -X -v ON_ERROR_STOP=1 -c 'select count(*) from users' -c 'select count(*) from invoices'
```

Salin direktori arsip lengkap ke penyimpanan terenkripsi di luar VPS. Checksum mendeteksi kerusakan saja; pulihkan hanya dari sumber tepercaya. Uji di lingkungan terisolasi, bandingkan jumlah baris dan saldo terhadap catatan pada waktu backup. Skrip hanya membuat DB baru, tidak mengubah tujuan layanan, peran, kredensial atau DNS. Hapus database latihan setelah pemeriksaan. Simpan kunci terpisah. Untuk instalasi baru tanpa dump, migrasi pada database kosong tidak mengembalikan riwayat lama.

## Prosedur lama untuk pemasangan Node

<!-- /coderabbit-ai-generated:v1 -->

Untuk IP baru dengan nama portal tetap. Jangan menjalankan change-domain.sh. Status: latihan pada skema PostgreSQL sintetis, belum merupakan bukti pemulihan produksi.

## Sebelum menyentuh DNS

1. Pastikan mesin lama tidak dapat hidup lagi sebagai penulis kedua. Catat waktu dump, batas kehilangan data dan transaksi setelah waktu itu. Periksa worker yang masih menjalankan AFK; pertahankan volume dan jangan instal ulang worker. Periksa pekerjaan VPS, perpanjangan, notifikasi dan pembayaran setelah waktu dump terhadap catatan provider sebelum menyalakan layanan. Saat start, Node menjalankan sweep sesi dan antrean otomatis.
2. Gunakan Ubuntu 22.04 kosong, konsol pemulihan provider serta akun sudo non-root. Uji SSH lewat terminal kedua, catat port lokal sshd dan aturan firewall provider. Perbarui paket OS. Periksa ruang untuk dump, database, image dan build; siapkan swap kecil bila RAM sempit dan belum ada swap. Aktifkan NTP dengan `sudo timedatectl set-ntp true`. Gunakan PostgreSQL dan pg_restore yang kompatibel dengan versi pembuat dump.
3. Siapkan `sudo install -d -m700 /root/zetavnc-recovery`. Gunakan hanya backup tepercaya, transfer privat, cocokkan checksum dari sumber dan pertahankan salinan asli di luar server. Jangan kirim isi konfigurasi, log mentah, kunci atau dump lewat chat.

| Berkas di direktori pemulihan | Sumber dan dampak bila hilang |
| --- | --- |
| db.dump | Arsip custom pg_dump -Fc terbaru dari storage/backups, salinan luar VPS atau unduhan bila tersedia. Dekripsi .age secara privat terlebih dahulu. Dump SQL polos perlu dipulihkan via psql -X -v ON_ERROR_STOP=1 pada DB uji kosong lalu diekspor ulang -Fc. Tanpa dump, riwayat akun, saldo, invoice, paket, game_files dan saves belum bisa dipulihkan. |
| .env | Salinan konfigurasi asli, mode 0600. Pertahankan VPS_SECRET_KEY, VPS_KEY_ID dan VPS_PREVIOUS_KEYS. Tanpa kunci yang sesuai, data seperti token provider, stok akun, 2FA, sandi VPS, SMTP dan kunci worker terenkripsi tidak bisa dibaca. Jangan membuat pengganti untuk membuka data lama. Cari salinan kunci; bila hilang, rencanakan pemulihan akses dan input ulang token bersama pemilik. |
| storage/ | Salin seluruh direktori biasa tanpa symlink. Jika tidak ada, inventarisasi kehilangan berkas dan backup dahulu. JAR/JAD serta arsip RMS pada versi ini ada di PostgreSQL. Progres yang belum diarsipkan memerlukan volume Docker zeta-UUID asli pada host sesi. |
| Terpisah | Selamatkan wg0, konfigurasi peer, kunci age, Nginx dan sertifikat. Tanpa wg0, VPN perlu dikonfigurasi ulang beserta klien. Nginx dan TLS dapat dibuat ulang. Installer tidak memindahkan volume, WireGuard atau kunci age. |

## Konfigurasi dan eksekusi

Edit **salinan** .env dengan sudoedit. Hapus definisi ganda. Kosongkan GATEWAY_API_KEY dan CALLBACK_SECRET; hapus DATABASE_URL dan ADMIN_PASSWORD. Pertahankan pengaturan email, Telegram, Turnstile, Firebase, VPN dan Fintar sesuai mode asal. Pastikan ADMIN_EMAIL aktif untuk Certbot; akun admin lama tetap berasal dari dump.

```dotenv
PUBLIC_URL=https://zetavnc.zeetasi.cloud
ADMIN_HOST=admin.zeetasi.cloud
MAIL_DOMAIN=zeetasi.cloud
PORT=3000
BIND=127.0.0.1
```

Konfirmasi nama Viewer dengan pemilik. Untuk mode publik, set VNC_PUBLIC_HOST sesuai nama tersebut (contoh vnc.zeetasi.cloud), DNS-only ke IP listener baru. Untuk VPN pulihkan wg0 dan resolusi privat VNC_VPN_HOST dahulu. Jangan membuka port Viewer publik untuk VPN. Periksa pembatasan IP sesuai [Emulator](EMULATOR.md).

Ubah A kedua portal ke IP baru dan AAAA hanya jika IPv6 aktif. Untuk Cloudflare ubah origin, gunakan Full (strict) dengan sertifikat valid. Pastikan validasi Certbot HTTP-01 pada kedua nama tidak terkena challenge. Bila DNS-only, jangan aktifkan filter khusus Cloudflare. Izinkan hanya SSH yang diuji, 80/443 dan port Viewer/VPN yang benar-benar diperlukan. Jangan publikasikan 3000, Docker atau PostgreSQL.

Dari checkout Git rilis terverifikasi di /opt/zetavnc pada mesin kosong (tanpa .env atau storage di checkout), jalankan di terminal interaktif:

```bash
cd /opt/zetavnc
read -rp 'Port SSH aktif di VPS: ' port
sudo env SSH_PORT="$port" bash deployment/scripts/install.sh --restore
```

Installer menolak database yang sudah ada. Restore memakai role zetavnc, satu transaksi pg_restore tanpa pemilik/ACL lama. Installer memasang dependensi, membangun portal dan emulator, menjalankan npm run db serta menguji dekripsi data tanpa mencetak isinya. Bila tidak ada ciphertext, kecocokan kunci tidak dapat dibuktikan. Periksa hitungan tabel dan pending-*.csv di direktori pemulihan melalui terminal kedua. CSV hanya mencatat ID, status dan waktu invoice ZetaPay tertunda. Jangan mengkreditkan atau membatalkan sebelum memeriksa bukti dan keputusan pemilik. Poller Node tetap dapat memeriksa Fintar, tetapi melewati ZetaPay tanpa kuncinya.

Ketik LANJUT hanya setelah rekonsiliasi dan pemeriksaan sesi. Installer memvalidasi SMTP2GO, mengaktifkan systemd, Nginx dan UFW, lalu Certbot dan health check. Bila gagal sebelum persetujuan, pertahankan .restore-pending dan hentikan proses. Periksa sumber kegagalan, gunakan snapshot VPS kosong untuk mengulang; jangan hapus database untuk memaksa instalasi. Bila gagal setelah aktivasi, isolasi trafik, hentikan penulis baru, amankan transaksi sejak restore dan rekonsiliasi sebelum kembali ke snapshot.

## Bukti wajib sebelum lanjut

```bash
sudo nginx -t
sudo systemctl is-active zetavnc zetavnc-backup.timer
sudo bash deployment/scripts/health-check.sh
curl -fsS https://zetavnc.zeetasi.cloud/api/health
curl -fsS https://admin.zeetasi.cloud/api/health
```

- Cocokkan IP origin lewat DNS atau panel proxy dan akses log VPS baru. Periksa login pelanggan dan admin dengan 2FA, saldo, paket, invoice lama, game dan simpanan. Jalankan Orbit lewat browser, uji input lalu hentikan hanya sesi uji.
- Perbarui allowlist IP lama di firewall provider dan worker. Periksa ZETA_CONTROL_URL, ZETA_WEB_ORIGIN, kunci pairing dan status region sesuai [Regions](REGIONS.md). Uji sesi region dan Viewer. Bila diproxy, ikuti [Cloudflare](CLOUDFLARE.md) untuk sinkronisasi rentang Nginx/nftables dan timer zetavnc-edge. Pastikan worker dan POST https://zetavnc.zeetasi.cloud/api/fintar/webhook tidak menerima challenge.
- Catat waktu, hasil dan selisih data tanpa rahasia. Setiap bulan dan setelah rotasi kunci, ulangi restore backup terbaru di VM terisolasi tanpa akses provider atau worker produksi. Berhenti sebelum aktivasi. Uji otomatis lokal: pada checkout tanpa .env dan DB uji zetavnc, jalankan npm ci lalu bash tests/recovery.sh. Uji ini memakai skema sementara, bukan data produksi.