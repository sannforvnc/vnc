<!-- coderabbit-ai-generated:v1 -->

# Batas keamanan ZetaVNC

- Argon2id, cookie HttpOnly SameSite Strict dan Secure dalam produksi. Token acak disimpan sebagai hash SHA256, masa berlaku 12 jam. Akses menggunakan nama host dan tabel token admin/pelanggan terpisah secara logis. Pengaturan Origin ketat memerlukan Host yang dipertahankan reverse proxy. Batasi akses backend ke loopback.
- Kontrol kepemilikan dan kuota diperiksa di server. Koneksi browser memerlukan autentikasi dan pemeriksaan Origin sebelum proxy WebSocket. Kredensial VNC hanya hidup selama instans berjalan. Port eksternal terikat 127.0.0.1. VNC mentah tidak menyediakan keamanan transport untuk internet.
- Batas JAR 8 MiB, hasil dekompresi 32 MiB, maksimal 3000 entri, JAD 64 KiB. Validasi nama, ZIP, CRC, manifest, entri kelas MIDlet dan pasangan JAD; URL JAD tidak diunduh. SHA256 dan versi disimpan bersama file. Validasi struktur tidak membuktikan keamanan kode. Pemindai malware belum terintegrasi.
- UID kontainer 12001, jaringan none, root filesystem read-only, no-new-privileges, tanpa capability, tmpfs 64 MiB, heap 192 MiB, memori 512 MiB, CPU 1 dan batas 128 proses. Periksa dukungan cgroup VPS sebelum penggunaan. Belum ada kuota disk per volume atau pembatasan penyimpanan akun secara menyeluruh. Node memakai grup Docker yang berprivilege tinggi; pisahkan broker runtime dari proses HTTP sebelum membuka unggahan tak tepercaya secara komersial.
- Satu proses Node menguasai peta instans dan listener. Jangan menjalankan dua replika pada database yang sama. Backup mengandung data privat dan hash password; simpan di volume terenkripsi terbatas. Gunakan kunci berbeda antara pengujian dan produksi.
