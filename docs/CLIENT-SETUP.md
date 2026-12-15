<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:1795b6b72947c70d7356271789633d74ce6f9e2b65ab037272500074abd6f71c -->

# Profil perangkat dan RealVNC Viewer

## Viewer publik tanpa VPN

Buka sesi Online → RealVNC Viewer dari jaringan yang sama dengan aplikasi. Portal otomatis mengizinkan IP saat ini. Di Viewer buat koneksi, salin `host::port`, kosongkan username, lalu masukkan password sesi. Ini bukan pengisian password otomatis di aplikasi lain. Setelah restart muat ulang detail. Setelah berganti WiFi/data seluler buka lagi panel atau pilih **Izinkan IP saya sekarang**. Hapus IP lama lewat daftar. Koneksi publik tidak terenkripsi; pilih Main di Web lewat HTTPS atau VPN untuk input sensitif.

Di Viewer ketuk ikon keyboard aplikasi atau gunakan **Ketik dari panel**. Di web gunakan **Keyboard**, **Ketik teks** atau tap kolom. Browser tertentu memerlukan ketukan untuk membuka IME meskipun fokus sudah aktif. Mode Sentuh langsung mengirim tap dan drag. Di Trackpad geser kursor, tap untuk klik, tahan lalu geser untuk drag.

<!-- /coderabbit-ai-generated:v1 -->

Pilih profil perangkat sebelum memulai template, unggah JAR, atau mulai dari File saya. Pada sesi berstatus Error, pilih profil lalu klik **Coba profil ini**. Sesi, region, versi game, dan volume RMS yang sama dipakai kembali. Profil mengatur ukuran layar FreeJ2ME; dukungan MIDlet dan jaringan game tidak berubah.

Jalankan installer utama dengan `--update-vpn` untuk mengaktifkan WireGuard dan pembuatan profil dari portal. Jalankan hanya di server utama. Buka UDP 51821 jika penyedia VPS memakai firewall tambahan. Setelah itu, buka sesi yang Online, buka **RealVNC Viewer**, unduh profil WireGuard, dan impor serta aktifkan tunnel di perangkat. Pakai alamat dan password VNC yang ditampilkan portal. Simpan profil `.conf` secara privat; file memuat kunci perangkat. RealVNC Viewer dan WireGuard masih meminta interaksi di perangkat.

Profil yang sudah terhubung dengan akun tetap dapat dipakai. Jika admin pernah memasang VPN di luar installer, tetap gunakan profil lama. Server utama meneruskan koneksi VNC untuk sesi di semua region; worker tidak perlu membuka port VPN.
