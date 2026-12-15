<!-- coderabbit-ai-generated:v1 -->

# Batas keamanan ZetaVNC

- Argon2id, cookie HttpOnly SameSite Strict dan Secure dalam produksi. Token acak disimpan sebagai hash SHA256, masa berlaku 12 jam. Akses menggunakan nama host dan tabel token admin/pelanggan terpisah secara logis. Pengaturan Origin ketat memerlukan Host yang dipertahankan reverse proxy. Batasi akses backend ke loopback.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:fa12b2c0f862692a64fb8a79d200c321fff87484d5abd3b411b8c49762c0231f -->

- Kontrol kepemilikan dan kuota diperiksa di server. Koneksi browser memerlukan autentikasi dan pemeriksaan Origin sebelum proxy WebSocket. Kredensial VNC hanya hidup selama instans berjalan. Akses Viewer eksternal opsional hanya tersedia setelah admin menyiapkan WireGuard, firewall, DNS privat, dan IP peer unik. Listener diikat pada alamat interface WireGuard dan memeriksa IP peer milik akun. VNC mentah tidak menyediakan keamanan transport untuk internet; jangan meneruskannya ke interface publik. Penyediaan VPN dan verifikasi perangkat nyata belum otomatis.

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
