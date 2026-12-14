<!-- coderabbit-ai-generated:v1 -->

# Region VPS ZetaVNC

Setelah memperbarui server utama, buka **Admin → Server → Region VPS**. Isi nama, misalnya *Jakarta 2*, dan batas sesi bersamaan. Jalankan perintah yang ditampilkan di terminal VPS worker Ubuntu 22.04/24.04, lalu masukkan token saat diminta. Token berlaku dua jam dan hanya bisa dipakai untuk satu pendaftaran. Tombol **Token baru** mengganti token yang kedaluwarsa selama worker belum terdaftar; jalankan ulang installer dan masukkan token baru.

Installer worker menyiapkan Docker, membangun image FreeJ2ME yang sama, dan menjalankan layanan systemd `zetavnc-worker`. Worker membuat sambungan WebSocket melalui HTTPS ke portal admin, sehingga perlu akses keluar ke HTTPS dan repositori paket saat pemasangan. Nginx ZetaVNC meneruskan upgrade WebSocket. Worker ZetaVNC tidak mempublikasikan port Docker atau VNC. Aplikasi tidak meminta atau menyimpan password SSH.

Panel menampilkan IP yang terlihat oleh server utama. Jika metadata AWS EC2 (IMDSv2) atau DigitalOcean tersedia, region cloud tampil otomatis. Pada penyedia lain, masukkan label lokasi saat membuat region.

Pelanggan dapat memilih region online di **Emulator → Buat sesi**. Kuota pelanggan berlaku di semua region, sementara kapasitas server dan RAM diperiksa per worker. Sesi yang dimulai ulang tetap memakai region yang sama agar volume penyimpanannya ditemukan. Game tetap offline di dalam kontainer. Browser dan VNC lewat VPN yang sudah aktif menggunakan portal utama sebagai relay, sehingga koneksi video tetap melewati server utama.

Cek `sudo systemctl status zetavnc-worker` dan `sudo journalctl -u zetavnc-worker -n 50 --no-pager` jika panel belum menampilkan Online. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b3b6972879ef77025e77c3b455797c558c35ff7fd8c05a0d1a0b713f46f17323 -->

Worker baru memasang timer update otomatis. Untuk VPS lama, buka **Admin → Server → Region VPS → Aktifkan update otomatis di VPS yang sudah terpasang**, jalankan perintah sekali dengan ID region yang sama, dan tekan Enter pada prompt token. Selanjutnya worker memeriksa rilis server utama sekitar setiap lima menit. Server utama menerbitkan versi sesudah health check; worker memvalidasi commit dari cabang Git yang sama dan menunggu Docker tidak mendeteksi sesi ZetaVNC aktif sebelum memperbarui.

<!-- /coderabbit-ai-generated:v1 --> Konfigurasi lokal dilindungi oleh izin root. Cadangan RMS dari portal masuk ke database utama; volume aktif di worker tetap perlu strategi backup VPS tersendiri.
