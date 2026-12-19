<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b11155ad70fb7157cdecf498fbfe1b4528a565ddaca62517cddb251206cdb7fa -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e1c19d1de0cec412384be488b2bcdd6f342141dc3de7e743fbc22a26a9afe0bc -->

# Batas keamanan ZetaVNC

## Akses region

ssh2 menangani handshake dan pin SHA256 sebelum autentikasi SSH. Portal hanya menerima IPv4 unicast publik, bukan hostname; batasi juga egress portal ke alamat manajemen terpercaya. Utamakan user sementara dengan sudo noninteraktif. Kunci Ed25519 layanan dienkripsi dengan VPS_SECRET_KEY, terikat ID region, dan dibatasi forced command tanpa forwarding. Jangan merekam isi permintaan atau header WebSocket. Pengguna docker tetap mempunyai wewenang tinggi di host: pisahkan worker dari portal. Gunakan VPS khusus.

Gerbang WSS memeriksa Origin portal, tiket HMAC sekali pakai 60 detik pada subprotokol kedua, identitas sesi dan izin aktif dari kontrol. Pencabutan diperiksa saat sweep; izin kedaluwarsa setelah 35 detik tanpa pembaruan. Nginx lokal wajib menimpa X-Real-IP dan hanya meneruskan /vnc. RealVNC publik tetap tanpa enkripsi, memerlukan pilihan eksplisit. Listener bisa berada pada worker; gunakan DNS-only dan batas IP. JAR privat tetap memakai network none. Soket Unix sesi dibuat di subdirektori khusus dalam /dev/shm dan hanya direktori itu dipasang pada kontainer. Pantau juga pemakaian tmpfs host.

<!-- /coderabbit-ai-generated:v1 -->

## Akses cloud dan akun

Token provider dan kata sandi awal VPS menggunakan AES-256-GCM dengan IV acak dan konteks per objek. API admin hanya menunjukkan akhiran token. Kunci master `VPS_SECRET_KEY` 32 byte dalam base64; `VPS_KEY_ID` mengidentifikasi kunci aktif. Sebelum rotasi, simpan kunci lama dalam peta JSON `VPS_PREVIOUS_KEYS` menurut ID, pasang kunci baru dan ID baru bersama, lalu restart. Pertahankan kunci lama selama ada data atau backup yang membutuhkannya. Tidak ada enkripsi ulang otomatis. Lindungi `.env` dan akses Docker. Dump berisi ciphertext kolom rahasia tetapi masih memuat informasi pribadi; aktifkan backup age di INSTALL.

Gunakan token khusus dengan hak minimum. Pisahkan akun produksi dan pengujian. Batasi akses Vultr ke IP egress portal. DO: gunakan scope droplet, image, SSH key dan tag sesuai operasi yang diizinkan. Linode: batasi PAT pada layanan yang dipakai. Lightsail: akun IAM khusus dengan hak baca region untuk tes, tanpa kredensial root. Jangan memberikan hak membuat server ke adapter yang tidak aktif. Civo: gunakan akun khusus dengan limit rendah dan jaringan khusus; firewall baru membatasi ingress ke SSH, egress TCP mengecualikan 25/465/587. Periksa aturan nyata dan isolasi jaringan sebelum menjual. Tidak ada jaminan pengendalian spam melalui protokol lain.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:624797391041b723e4c41aac459b1e8a3e8ad7e3a2fe78c8be8c3d763138d4c4 -->

Pengaturan akun → Verifikasi dua langkah: masukkan sandi, daftarkan kunci manual ke autentikator TOTP SHA-1 6 digit/30 detik, konfirmasi, simpan enam kode cadangan di luar portal. Kode cadangan disimpan sebagai hash. Kode autentikasi dikirim hanya lewat email. Telegram hanya untuk status AFK opsional. Kode 6 digit berlaku 10 menit, 5 percobaan, jeda 60 detik, maksimum 5/jam per alamat. Server menyimpan HMAC dan ID acak, memakai EMAIL_PEPPER dari installer. Reset lewat kode atau tautan 30 menit mencabut token, mempertahankan 2FA dan mengirim notifikasi. Saat daftar, cookie pelanggan baru terbit setelah verifikasi. Turnstile diaktifkan dengan kedua variabel pada [Cloudflare](CLOUDFLARE.md). Lindungi cadangan, VPS_SECRET_KEY, EMAIL_PEPPER dan SMTP2GO_WEBHOOK_SECRET. Lihat [Firebase](FIREBASE.md) untuk aturan penautan akun dan [SMTP2GO](SMTP2GO.md) untuk penolakan email.

Admin tidak dapat memakai Google atau reset via email. Dari terminal privat di /opt/zetavnc, operator berwenang dapat mengganti sandi admin tanpa menghapus 2FA:

```bash
sudo -v
read -rsp 'Sandi baru: ' newpass
printf '%s\n' "$newpass" | sudo -u zetavnc node --env-file=.env deployment/scripts/admin-password.mjs admin@zeetasi.cloud
unset newpass
```

Ganti alamat contoh dengan email admin yang sudah ada.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

- <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:23d304e17ef6a6f2d1e3621366b977e5232e76d4e611cd998bbe1119921a48bd -->

Argon2id, cookie HttpOnly dan Secure dalam produksi, tanpa Domain. Token acak disimpan sebagai hash SHA256. Admin Strict 12 jam dengan 2FA wajib di produksi. Pelanggan Lax 12 jam atau 30 hari bergeser dengan batas 90 hari jika memilih Ingat saya. Lihat [panduan sesi dan VPS](HOME-VPS.md).

<!-- /coderabbit-ai-generated:v1 --> Akses menggunakan nama host dan tabel token admin/pelanggan terpisah secara logis. Pengaturan Origin ketat memerlukan Host yang dipertahankan reverse proxy. Batasi akses backend ke loopback.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:fa12b2c0f862692a64fb8a79d200c321fff87484d5abd3b411b8c49762c0231f -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:72f1434085d942eec776ed1d3597c742104edfbb3932536a27ed5f2145f9ac5c -->

- Browser: Origin, akun dan sesi diverifikasi sebelum WebSocket. Gunakan HTTPS/WSS. Viewer mode `vpn` tetap memerlukan peer WireGuard privat. Mode `public` adalah pengecualian eksplisit: listener portal meneruskan RFB setelah memeriksa status sesi, hak akun dan IP. Jangan publikasikan port kontainer. **VNC publik tidak terenkripsi**: pengamat jaringan bisa melihat layar dan input. Gunakan web atau VPN untuk data sensitif. Tidak ada jaminan TLS/VeNCrypt atau kompatibilitas aplikasi tertentu.
- Izin otomatis saat membuka panel berlaku per sesi maksimal 12 jam; tiga IPv4 atau prefix IPv6 /64 per akun, IP keempat menggantikan yang tertua. CGNAT dan /64 dapat dipakai bersama. Superadmin dapat menonaktifkan filter IP per pelanggan; tindakan ini membuat siapa pun dapat mencoba autentikasi dan memutus koneksi Viewer lama. Password acak delapan karakter hanya di memori selama sesi, file sementara di tmpfs. Port tinggi bukan mekanisme autentikasi.
- Batas listener: empat klien, 5 koneksi/menit per IP, 30/sesi, penalti bertingkat, tenggat handshake 10 detik. SecurityResult VNCAuth dihitung tanpa menyimpan challenge: 5 kegagalan per IP atau 20 per sesi mengunci akses baru 15 menit. Pemeriksaan berkala sekitar 10 detik; hapus IP memutus koneksi terkait. Nginx harus menimpa X-Forwarded-For dengan $remote_addr, Express produksi hanya memercayai loopback. Jangan taruh proxy tambahan yang menyamakan IP pelanggan.
- Agen di 127.0.0.1:5901 kontainer menerima pesan terbatas 4 KiB lewat socat. Jangan memublikasikannya. Endpoint ketik dibatasi 200 karakter dan 10 permintaan per menit per akun. Teks tidak masuk log atau database portal; game sendiri tetap dapat memproses atau menyimpan input. Gunakan hanya game tepercaya.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->
- Batas JAR 8 MiB, hasil dekompresi 32 MiB, maksimal 3000 entri, JAD 64 KiB. Validasi nama, ZIP, CRC, manifest, entri kelas MIDlet dan pasangan JAD; URL JAD tidak diunduh. SHA256 dan versi disimpan bersama file. Validasi struktur tidak membuktikan keamanan kode. Pemindai malware belum terintegrasi.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:ce0a0aa72ad7f5924b969a928ff95c76364defbfdae623595442d289bfc8c853 -->

- UID kontainer 12001, jaringan `none` secara default atau `zeta-game` untuk template publik berizin, root filesystem read-only, no-new-privileges, tanpa capability, tmpfs 64 MiB, heap 192 MiB, memori 512 MiB, CPU 1 dan batas 128 proses. Periksa dukungan cgroup VPS sebelum penggunaan. Belum ada kuota disk per volume atau pembatasan penyimpanan akun secara menyeluruh. Node memakai grup Docker yang berprivilege tinggi; pisahkan broker runtime dari proses HTTP sebelum membuka unggahan tak tepercaya secara komersial.

### Egress sesi

- Unggahan pribadi dan operasi RMS selalu `--network none`. Mode `restricted` memerlukan izin admin per game. Sebelum peluncuran, host eksekusi memeriksa konfigurasi bridge, posisi hook dan sidik aturan terpasang lewat soket systemd. Jika verifikasi gagal, sesi baru memakai `none`. Ini pemeriksaan saat peluncuran; hentikan sesi sebelum mengubah jaringan atau firewall. Perubahan firewall saat sesi sudah aktif tidak otomatis memutus sesi itu.
- Bridge `zeta-game` memakai IPv4 `172.30.240.0/24`, IPv6 dan ICC nonaktif. `INPUT` memblokir akses ke alamat lokal host termasuk IP publik lokal. `DOCKER-USER` memblokir alamat privat, metadata, CGNAT, multicast, WireGuard, bridge Docker, DNAT dan SMTP 25/465/587. Docker meneruskan DNS ke `1.1.1.1` (UDP/TCP 53); TCP publik lainnya diizinkan. Koneksi baru dibatasi per IP sumber (`hashlimit` 20/detik, burst 40; alternatif `recent` memblokir sejak hit ke-20 dalam satu detik). Periksa juga pemetaan NAT publik penyedia cloud yang bukan IP lokal host.
- Ini bukan daftar domain. Game bisa mengirim data ke tujuan publik, memakai DNS terenkripsi lewat HTTPS atau menyalahgunakan bandwidth. Tinjau setiap versi sebelum memberi akses. HTTP dan socket biasa tidak mengenkripsi kredensial. Pelanggan hanya menerima diagnosis terpilih; keluaran Docker tidak dikirim melalui API sesi.

<!-- /coderabbit-ai-generated:v1 -->
- Satu proses Node menguasai peta instans dan listener. Jangan menjalankan dua replika pada database yang sama. Backup mengandung data privat dan hash password; simpan di volume terenkripsi terbatas. Gunakan kunci berbeda antara pengujian dan produksi.
