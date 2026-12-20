<!-- coderabbit-ai-generated:v1 -->

# Pindah domain tanpa mengubah alamat Viewer

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:93126437aaa625f1d283668b89b85f491efb8af90230549bb40c76d5d76ff084 -->

Jika hanya IP server berubah dan kedua nama portal tetap, gunakan [pemulihan VPS](RECOVERY.md). Contoh di bawah khusus perubahan nama host: ganti kedua nama example.org dengan host asal yang berbeda dari tujuan. Viewer vnc.zeetasi.cloud tetap DNS-only.

<!-- /coderabbit-ai-generated:v1 -->

## Sebelum mulai

1. Di DNS, buat A/AAAA untuk kedua host baru. Jangan pasang AAAA jika VPS tidak melayani IPv6. Pertahankan kedua host lama, sertifikat dan pembaruannya. Untuk proxy, aktifkan Full (strict), WebSocket dan lewati cache API di Cloudflare. Lihat [Cloudflare](CLOUDFLARE.md).
2. Atur [Firebase](FIREBASE.md), kedua hostname Turnstile dan [SMTP2GO](SMTP2GO.md) sebelum menerima pendaftaran. Pakai email kontak Certbot yang aktif. Periksa kapasitas disk untuk dump, dependensi dan build.
3. Jalankan di instalasi Git /opt/zetavnc, Node 24, Ubuntu, PostgreSQL socket standar, nginx dengan vhost sites-available/zetavnc aktif dan sertifikat lama dalam blok server, backend port 3000. Gunakan checkout rilis baru atau skrip dari SHA rilis dengan --release SHA. Uji dulu:

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:3fe19968a8f859ddd9c9c7bafd118d3cd1e268dbd024dfb7d265bd6baf062c3d -->

```bash
cd /opt/zetavnc
args=(--old-web web-lama.example.org --old-admin admin-lama.example.org --new-web zetavnc.zeetasi.cloud --new-admin admin.zeetasi.cloud --keep-vnc vnc.zeetasi.cloud --certbot-email admin@zeetasi.cloud --notice-days 30)
sudo bash deployment/scripts/change-domain.sh "${args[@]}" --dry-run
sudo bash deployment/scripts/change-domain.sh "${args[@]}" --yes
```

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:214ce34973f2f3ecf6715c6698a33416ed4a2e4e3941b4c3125d741fe90afdf1 -->

Tambahkan --proxied pada kedua perintah jika kedua host baru diproksikan Cloudflare. IP dicek terhadap daftar resmi. Untuk DNS langsung, alamat harus cocok dengan antarmuka lokal. Jika A record tidak cocok dengan antarmuka, skrip memeriksa IPv4 publik keluar melalui api.ipify.org dan ipv4.icanhazip.com memakai HTTPS tanpa proxy; jika satu layanan tidak tersedia, gunakan layanan yang berhasil. Jika hasil keduanya berbeda atau tidak ada yang berhasil, skrip berhenti. Layanan tersebut melihat IP publik server. Perbandingan IP keluar membantu mengenali NAT tetapi tidak memastikan penerusan port 80 masuk; Certbot tetap memverifikasi akses dari luar. AAAA yang tidak cocok dengan antarmuka lokal tetap ditolak. Proxy tepercaya mengatur alamat klien; aktifkan juga sinkronisasi rentang pada menu Cloudflare. Untuk Origin CA gunakan --origin-cert /path/fullchain.pem --origin-key /path/private.pem --origin-ca /path/origin-ca.pem dengan path absolut, hanya di belakang proxy. Tanpa opsi itu Certbot meminta sertifikat untuk dua nama baru saja. --yes melewati konfirmasi, bukan validasi atau pengaman sesi.

<!-- /coderabbit-ai-generated:v1 -->

## Saat dan sesudah migrasi

- Jika ada sesi aktif atau sedang dibuat, tunggu dan ulangi. Pembuatan sesi baru ditahan selama update. Build terpisah, kemudian restart backend dan reload nginx. Health check lokal memeriksa HTTP, TLS, login, /api/health dan handshake /vnc/health (101). Coba pula sesi noVNC nyata setelah migrasi.
- Semua pengguna perlu masuk ulang karena cookie terikat host. Konfigurasi sesi dan gamepad di database tetap ada; pengaturan lokal browser tidak berpindah otomatis. Admin menggunakan email akun yang sudah ada.
- Web lama menampilkan pemberitahuan tanpa sumber eksternal dan menghitung mundur 10 detik. Setelah batas pertama (default 30 hari, 0 untuk langsung), nginx merespons 301 dengan path dan query. Menjalankan ulang tidak menggeser batas. Admin lama 302; API lama 410 JSON. Ubah ZETA_CONTROL_URL di /etc/zetavnc-worker.env pada setiap worker, lalu restart worker saat tidak ada sesi. Polling pembayaran tetap ke gateway; ubah callback opsional dan webhook email.
- Backup domain berada di /var/backups/zetavnc/domain-TIMESTAMP, dump PostgreSQL di storage/backups. Jika aktivasi gagal, skrip memulihkan konfigurasi, aset, dependensi dan kunci terenkripsi. Untuk rollback manual: `sudo bash /opt/zetavnc/deployment/scripts/change-domain.sh --rollback 20261217T120000Z --yes` (ganti timestamp). Lakukan sebelum rilis lain. Jika revisi berubah, Git kembali ke revisi sebelumnya dalam mode detached; gunakan lagi skrip rilis dengan --release. Migrasi skema aditif dan sertifikat baru dipertahankan. Jangan pulihkan seluruh dump di atas transaksi baru. Cek nginx -t, systemctl status zetavnc dan login ulang.
