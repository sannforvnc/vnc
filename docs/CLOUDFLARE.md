<!-- coderabbit-ai-generated:v1 -->

# ZetaVNC di belakang Cloudflare

## Pisahkan web dan Viewer

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:c8c9928978f25e18d7b90f240c814c5f999260e340ea06209e74c736ad266b97 -->

- `zetavnc.zeetasi.cloud` dan `admin.zeetasi.cloud`: proxy aktif, HTTPS Full (strict), sertifikat valid untuk kedua host (Origin CA atau sertifikat publik), WebSockets aktif. Jangan cache `/api/*`, sesi, autentikasi dan QRIS. Hindari tantangan JS pada callback provider, endpoint worker dan upgrade WebSocket. noVNC menggunakan WSS pada domain web, websockify mengirim heartbeat 25 detik dan Player mencoba sambung ulang. Koneksi masih dapat terputus. Uji klien aktif dan idle lebih dari 10 menit di kedua domain yang relevan.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b9f37769831d718d7112beca5fa62ee7ad0d555d35f4e84cdd171c920a8f0b39 -->

- `vnc.zeetasi.cloud`: DNS-only ke IP Viewer terpisah; set `VNC_PUBLIC_HOST` ke nama itu. Port TCP 25000–25099 bukan trafik HTTP. Pisahkan IP atau siapkan gerbang lain dengan penerusan TCP transparan lewat jaringan privat yang mempertahankan IP sumber. Proxy TCP biasa yang mengganti IP akan merusak allowlist. ZetaVNC tidak menyediakan server gerbang tambahan otomatis. Jika kedua nama menuju IP yang sama maka IP origin web terlihat. Raw Viewer tidak terenkripsi; prioritaskan web atau WireGuard. Perlindungan volumetrik membutuhkan mitigasi upstream provider atau produk seperti Spectrum dengan cakupan port yang sesuai.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

## Aktifkan secara bertahap

1. Simpan akses konsol provider, cek SSH dan catat aturan lama. Script ini untuk server khusus yang tidak berbagi port 80/443 dengan situs lain. Pastikan kedua hostname benar-benar sudah diproxy dan validasi TLS berhasil sebelum membatasi origin. Nginx lama tidak diganti oleh updater. Bandingkan `deployment/nginx/zetavnc.conf` dengan `/etc/nginx/sites-available/zetavnc`, gabungkan dua include, map, zona limit, directive `set`, limit dan header proxy tanpa menimpa konfigurasi TLS Certbot. Letakkan bagian http satu kali dan include site di blok server yang melayani aplikasi. Pertahankan Node di 127.0.0.1. Nginx menimpa X-Forwarded-For dengan `$remote_addr` dan hanya mempercayai CF-Connecting-IP dari jaringan terdaftar.
2. Di `/opt/zetavnc`, pastikan checkout root-owned. Pasang unit dan uji sebelum mengaktifkan:

```bash
sudo apt-get install -y nftables python3 curl
sudo nginx -t && sudo systemctl reload nginx
sudo install -m644 deployment/systemd/zetavnc-edge.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo bash deployment/scripts/cloudflare.sh --dry-run
sudo systemctl enable --now zetavnc-edge.timer
```

3. Admin → VPS Cloud → Keamanan & Cloudflare → Aktifkan. Timer memeriksa permintaan tiap menit dan menyegarkan rentang harian. Cek status setelah satu menit serta `sudo journalctl -u zetavnc-edge.service`. Sinkronisasi mengunduh daftar IPv4 dan IPv6, memvalidasinya, menguji Nginx dan memasang tabel nft `inet zeta_edge` sebelum UFW. Aturan UFW SSH tetap berlaku. Nginx juga menolak sumber langsung. Jangan menjalankan flush global nftables. Uji pembaruan sertifikat, callback QRIS, worker, login, IP pengguna dan Viewer. Pulihkan lewat konsol dengan `sudo bash deployment/scripts/cloudflare.sh --off` sebelum mematikan proxy. Origin CA tidak dipercaya langsung oleh browser; untuk mode langsung pasang sertifikat publik.
4. Opsional untuk Viewer publik di mesin listener dengan database lokal: pastikan semua pelanggan memakai kunci IP dan port tidak tumpang tindih dengan SSH atau aplikasi lain. `sudo install -m644 deployment/systemd/zetavnc-viewer-filter.{service,timer} /etc/systemd/system/`, `sudo systemctl daemon-reload`, `sudo systemctl enable --now zetavnc-viewer-filter.timer`. Timer mengaktifkan SYN cookies dan memuat set sumber tiap 5 detik (kedaluwarsa 20 detik), membatasi koneksi baru dan membuang IP tak terdaftar. Tunggu satu siklus setelah mengizinkan IP. Pembatasan per sesi tetap dilakukan Node; maksimal 12 koneksi per IP antar-listener per proses. Mode izinkan semua IP tidak menembus filter ini. Untuk melepasnya, hentikan timer dengan `sudo systemctl disable --now zetavnc-viewer-filter.timer` lalu `sudo bash deployment/scripts/viewer-filter.sh --off`. Jangan aktifkan layanan nftables global yang menghapus aturan Docker/UFW saat restart.
5. Turnstile: daftarkan kedua host pada widget, isi `TURNSTILE_SITE_KEY` dan `TURNSTILE_SECRET_KEY` di `.env`, restart. Tanpa keduanya tantangan nonaktif, satu kunci saja menolak request. Siteverify memeriksa keberhasilan, hostname dan aksi. Skrip widget dinamis resmi tidak dipatok SRI. Under Attack dapat dinyalakan di dasbor Cloudflare; uji pengecualian yang dibutuhkan layanan non-browser. Tidak ada token pengelolaan Cloudflare di portal.

Rujukan: [port proxy](https://developers.cloudflare.com/fundamentals/reference/network-ports/), [WebSockets](https://developers.cloudflare.com/network/websockets/), [header](https://developers.cloudflare.com/fundamentals/reference/http-request-headers/), [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), [IPv4](https://www.cloudflare.com/ips-v4) dan [IPv6](https://www.cloudflare.com/ips-v6).