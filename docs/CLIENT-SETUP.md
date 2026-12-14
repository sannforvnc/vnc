<!-- coderabbit-ai-generated:v1 -->

# Profil perangkat dan RealVNC Viewer

Pilih profil perangkat sebelum memulai template, unggah JAR, atau mulai dari File saya. Pada sesi berstatus Error, pilih profil lalu klik **Coba profil ini**. Sesi, region, versi game, dan volume RMS yang sama dipakai kembali. Profil mengatur ukuran layar FreeJ2ME; dukungan MIDlet dan jaringan game tidak berubah.

Jalankan installer utama dengan `--update-vpn` untuk mengaktifkan WireGuard dan pembuatan profil dari portal. Jalankan hanya di server utama. Buka UDP 51821 jika penyedia VPS memakai firewall tambahan. Setelah itu, buka sesi yang Online, buka **RealVNC Viewer**, unduh profil WireGuard, dan impor serta aktifkan tunnel di perangkat. Pakai alamat dan password VNC yang ditampilkan portal. Simpan profil `.conf` secara privat; file memuat kunci perangkat. RealVNC Viewer dan WireGuard masih meminta interaksi di perangkat.

Profil yang sudah terhubung dengan akun tetap dapat dipakai. Jika admin pernah memasang VPN di luar installer, tetap gunakan profil lama. Server utama meneruskan koneksi VNC untuk sesi di semua region; worker tidak perlu membuka port VPN.
