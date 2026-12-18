<!-- coderabbit-ai-generated:v1 -->

# Region VPS ZetaVNC

Setelah memperbarui server utama, buka **Admin → Server → Region VPS**. Isi nama, misalnya *Jakarta 2*, dan batas sesi bersamaan. Jalankan perintah yang ditampilkan di terminal VPS worker Ubuntu 22.04/24.04, lalu masukkan token saat diminta. Token berlaku dua jam dan hanya bisa dipakai untuk satu pendaftaran. Tombol **Token baru** mengganti token yang kedaluwarsa selama worker belum terdaftar; jalankan ulang installer dan masukkan token baru.

Installer worker menyiapkan Docker, membangun image FreeJ2ME yang sama, dan menjalankan layanan systemd `zetavnc-worker`. Worker membuat sambungan WebSocket melalui HTTPS ke portal admin, sehingga perlu akses keluar ke HTTPS dan repositori paket saat pemasangan. Nginx ZetaVNC meneruskan upgrade WebSocket. Worker ZetaVNC tidak mempublikasikan port Docker atau VNC. Aplikasi tidak meminta atau menyimpan password SSH.

Panel menampilkan IP yang terlihat oleh server utama. Jika metadata AWS EC2 (IMDSv2) atau DigitalOcean tersedia, region cloud tampil otomatis. Pada penyedia lain, masukkan label lokasi saat membuat region.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:506e57c01cd801ee044ddec5ef45dabbe8fa0958a159ba835cc16118386d9b4d -->

Pelanggan dapat memilih region online di **Emulator → Buat sesi**. Kuota pelanggan berlaku di semua region, sementara kapasitas server dan RAM diperiksa per worker. Sesi yang dimulai ulang tetap memakai region yang sama agar volume penyimpanannya ditemukan. Browser dan VNC lewat VPN tetap melewati portal utama sebagai relay. Jika portal dan worker sama-sama sudah diperbarui, relay memakai bingkai biner tanpa Base64. Jika jarak atau rute ke server utama menambah waktu tempuh, data biner tidak menghapus waktu tempuh tersebut. Bandingkan **Relay … ms** di Admin → Server dan beban CPU di Status untuk kedua lokasi. Angka relay adalah waktu bolak-balik ke worker, bukan ping ke server game.

Game selalu offline kecuali admin mengizinkan jaringan untuk template publik dan mengaktifkan mode terbatas pada portal serta worker. Untuk Ksatria Online, periksa centang **Izinkan jaringan terbatas** di **Koleksi Game**, dan pastikan `GAME_NETWORK=restricted` sudah disetel di `/opt/zetavnc/.env` pada server utama. Lihat [jaringan emulator](EMULATOR.md#jaringan-untuk-game-online) untuk perubahan pengaturan server utama. Untuk worker lama, gunakan perintah **Perbarui worker dan aktifkan jaringan game** di Admin → Server. Perintah itu memakai rilis yang diumumkan portal, menjaga token dan ID region, serta menunda update bila ada sesi aktif. Jangan ubah `--controller` ke domain baru sebelum portal di domain tersebut aktif.

Mulai sesi baru setelah **Jaringan game: firewall terverifikasi** muncul di panel. Jika firewall belum siap, jalankan pemeriksaan baca-saja `sudo /usr/local/libexec/zeta-egress --check` di worker dan lihat `sudo journalctl -u zeta-egress -n 30 --no-pager`. Firewall yang lolos tidak membuktikan server game bisa dijangkau atau protokol game didukung. Untuk membandingkan kinerja, gunakan game dan profil yang sama, lalu lihat diagnosis tiap sesi.

<!-- /coderabbit-ai-generated:v1 -->

Cek `sudo systemctl status zetavnc-worker` dan `sudo journalctl -u zetavnc-worker -n 50 --no-pager` jika panel belum menampilkan Online. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b3b6972879ef77025e77c3b455797c558c35ff7fd8c05a0d1a0b713f46f17323 -->

Worker baru memasang timer update otomatis. Untuk VPS lama, buka **Admin → Server → Region VPS → Aktifkan update otomatis di VPS yang sudah terpasang**, jalankan perintah sekali dengan ID region yang sama, dan tekan Enter pada prompt token. Selanjutnya worker memeriksa rilis server utama sekitar setiap lima menit. Server utama menerbitkan versi sesudah health check; worker memvalidasi commit dari cabang Git yang sama dan menunggu Docker tidak mendeteksi sesi ZetaVNC aktif sebelum memperbarui.

<!-- /coderabbit-ai-generated:v1 --> Konfigurasi lokal dilindungi oleh izin root. Cadangan RMS dari portal masuk ke database utama; volume aktif di worker tetap perlu strategi backup VPS tersendiri.
