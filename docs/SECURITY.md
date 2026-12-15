<!-- coderabbit-ai-generated:v1 -->

# Batas keamanan ZetaVNC

- Argon2id, cookie HttpOnly SameSite Strict dan Secure dalam produksi. Token acak disimpan sebagai hash SHA256, masa berlaku 12 jam. Akses menggunakan nama host dan tabel token admin/pelanggan terpisah secara logis. Pengaturan Origin ketat memerlukan Host yang dipertahankan reverse proxy. Batasi akses backend ke loopback.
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
