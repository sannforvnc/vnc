<!-- coderabbit-ai-generated:v1 -->

# Region VPS ZetaVNC

Setelah memperbarui server utama, buka **Admin → Server → Region VPS**. Isi nama, misalnya *Jakarta 2*, dan batas sesi bersamaan. Jalankan perintah yang ditampilkan di terminal VPS worker Ubuntu 22.04/24.04, lalu masukkan token saat diminta. Token berlaku dua jam dan hanya bisa dipakai untuk satu pendaftaran. Tombol **Token baru** mengganti token yang kedaluwarsa selama worker belum terdaftar; jalankan ulang installer dan masukkan token baru.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e414956a41f68a7c63c15f4eddf46bbe22b5c7265dd491f020ea737082be1d87 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:6cec6069cb586071e9f89b1d34a937fbefbbe27e5f4ccdcd7a8c96449fb7efdc -->

Pilih pairing manual tanpa password SSH seperti di atas, atau pemasangan SSH di [Admin](ADMIN.md) pada Ubuntu 22.04/24.04 atau Debian 12. Butuh IPv4 publik, port SSH yang sama dari luar dan dalam, DNS A untuk hostname baru, port 80/443 kosong, jam sinkron, 1 GiB RAM dan 4 GiB disk bebas minimum. Gunakan VPS kosong. Pemasangan terkelola memasang Docker dari repositori resmi bila belum ada, membangun image lokal dari sumber, mengatur UFW (SSH, HTTP untuk ACME, HTTPS dan opsional RealVNC), Certbot dan service. Untuk distribusi terpusat, sebelum bootstrap SSH isi `ZETA_WORKER_IMAGE=registry.example.org/tim/zetavnc@sha256:<64 digit heksadesimal>` di server utama. Gunakan image tepercaya dari Dockerfile rilis ini. Digest disematkan di `/etc/zetavnc-worker.image`; ubah berkas tersebut di worker sebelum update image atau hapus untuk kembali membangun lokal. Login password SSH hanya dinonaktifkan bila dipilih secara eksplisit dengan autentikasi kunci. Rollback menghapus agen, kunci layanan dan vhost; paket, image, sertifikat, akun sistem, firewall dan data tetap perlu ditinjau pemilik. Uninstall lokal: `printf 'uninstall\n' | sudo /usr/local/libexec/zeta-managed`.

<!-- /coderabbit-ai-generated:v1 -->

### Mengaktifkan akses langsung untuk worker manual

Selesaikan update agen dan tunggu hingga kosong. Contoh di worker, setelah mengganti hostname dan memastikan domain mengarah ke VPS:

```bash
cd /opt/zetavnc-worker
sudo bash deployment/scripts/worker-gateway.sh r-jakarta.zeetasi.cloud https://zetavnc.zeetasi.cloud
sudo systemctl restart zetavnc-worker
```

Isi nama host yang sama di Pengaturan region. Muat ulang portal agar CSP mengenal hostname. Gunakan DNS-only untuk rute langsung. Proxy Cloudflare untuk WebSocket dapat menambah jarak dan mengelompokkan batas IP pada alamat proxy. Gunakan Full (strict), lewati challenge khusus jalur ACME dan uji perpanjangan sertifikat. Jangan publikasikan 6090. Jika VNC_EXTERNAL_MODE=public di kedua sisi, worker memakai VNC_PUBLIC_HOST lokal atau host global bila dirutekan ke worker, dan VNC_PUBLIC_PORT_START/END (25000–25099). Pastikan DNS host RealVNC langsung dan port diizinkan. Password yang sudah dikirim lewat stdin saat launch dipakai Xtigervnc. Batas IP disinkronkan lewat kontrol. VPN tetap di portal.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e821ceccf03c03c10b69aaa82eb2f92102ea38bf08b6ac72a203a95f75a5246f -->

Jangan menaikkan kapasitas berdasarkan RAM saja. Saran di panel memakai MemAvailable dikurangi cadangan 700 MiB, 1,5 kali konsumsi sampel (minimal 192 MiB; sebelum sampel 512 MiB), beban satu menit dan 80% kapasitas CPU. Ini estimasi, bukan jaminan. Pantau OOM dan tekanan memori; uji zram dan pengaturan kernel pada VPS cadangan sebelum mengubah host produksi.

Dalam pemasangan terkelola, zram-tools dan vm.swappiness=60 bersifat opsional. Pastikan kernel mendukung zram dan periksa swapon --show. Penonaktifan login password SSH hanya ditawarkan jika memakai kunci privat, sesudah koneksi kunci layanan berhasil. Simpan akses konsol pemulihan dan uji kunci admin sendiri dahulu. File /etc/ssh/sshd_config.d/00-zetavnc.conf berlaku seluruh server; uninstall tidak mengaktifkan kembali password. Periksa sshd -T. Akses layanan zeta-deploy tidak menyediakan terminal.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

Panel menampilkan IP yang terlihat oleh server utama. Jika metadata AWS EC2 (IMDSv2) atau DigitalOcean tersedia, region cloud tampil otomatis. Pada penyedia lain, masukkan label lokasi saat membuat region.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:506e57c01cd801ee044ddec5ef45dabbe8fa0958a159ba835cc16118386d9b4d -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:20e2c94fe5f9d4ffd51e08856b436a0d092868f1be8ae1591e4fb19bb10dbfd9 -->

Pelanggan dapat memilih region online di **Emulator → Buat sesi**. Kuota pelanggan berlaku di semua region, sementara kapasitas server dan RAM diperiksa per worker. Sesi yang dimulai ulang tetap memakai region yang sama agar volume penyimpanannya ditemukan. Browser pelanggan mengutamakan WSS langsung jika tersedia. Jika gagal, relay terpisah dibatasi 16 penonton per region dan 64 total. Worker lama tetap memakai kanal lama hingga diperbarui. Bandingkan **Relay … ms** di Admin → Server dan beban CPU di Status untuk kedua lokasi. Angka relay adalah waktu bolak-balik ke worker, bukan ping ke server game.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:6e1ac8d1c3092a261ac9c246910c95ea58f064ca67d804852a36ac3f6cef603d -->

Game selalu offline kecuali admin mengizinkan jaringan untuk template publik dan mengaktifkan mode terbatas pada portal serta worker. Untuk Ksatria Online, periksa centang **Izinkan jaringan terbatas** di **Koleksi Game**, dan pastikan `GAME_NETWORK=restricted` sudah disetel di `/opt/zetavnc/.env` pada server utama. Lihat [jaringan emulator](EMULATOR.md#jaringan-untuk-game-online) untuk perubahan pengaturan server utama. Untuk worker lama, gunakan perintah **Perbarui worker dan aktifkan jaringan game** di Admin → Server. Perintah itu memakai rilis yang diumumkan portal, menjaga token dan ID region, serta menunda update bila ada sesi aktif. Jangan ubah `--controller` ke domain baru sebelum portal di domain tersebut aktif. Untuk pemasangan SSH baru, centang **Jaringan terbatas**. Pilihan otomatis untuk template online hanya mempertimbangkan server dengan kebijakan jaringan terverifikasi. Ini tidak menjamin server game tujuan tersedia.

<!-- /coderabbit-ai-generated:v1 -->

Mulai sesi baru setelah **Jaringan game: firewall terverifikasi** muncul di panel. Jika firewall belum siap, jalankan pemeriksaan baca-saja `sudo /usr/local/libexec/zeta-egress --check` di worker dan lihat `sudo journalctl -u zeta-egress -n 30 --no-pager`. Firewall yang lolos tidak membuktikan server game bisa dijangkau atau protokol game didukung. Untuk membandingkan kinerja, gunakan game dan profil yang sama, lalu lihat diagnosis tiap sesi.

<!-- /coderabbit-ai-generated:v1 -->

Cek `sudo systemctl status zetavnc-worker` dan `sudo journalctl -u zetavnc-worker -n 50 --no-pager` jika panel belum menampilkan Online. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b3b6972879ef77025e77c3b455797c558c35ff7fd8c05a0d1a0b713f46f17323 -->

Worker baru memasang timer update otomatis. Untuk VPS lama, buka **Admin → Server → Region VPS → Aktifkan update otomatis di VPS yang sudah terpasang**, jalankan perintah sekali dengan ID region yang sama, dan tekan Enter pada prompt token. Selanjutnya worker memeriksa rilis server utama sekitar setiap lima menit. Server utama menerbitkan versi sesudah health check; worker memvalidasi commit dari cabang Git yang sama dan menunggu Docker tidak mendeteksi sesi ZetaVNC aktif sebelum memperbarui.

<!-- /coderabbit-ai-generated:v1 --> Konfigurasi lokal dilindungi oleh izin root. Cadangan RMS dari portal masuk ke database utama; volume aktif di worker tetap perlu strategi backup VPS tersendiri.
