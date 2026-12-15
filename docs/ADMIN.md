<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:aadd047cea74ea7555c0c186f498def241bb62e599e1768abcc8d60062f1c57a -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f1660b5b254a9401777e3ca0d06ced06c0caf31c8d44e325dd9682e1f98c9fc5 -->

# Administrasi ZetaVNC

## Stok akun cloud

Buka **Admin → Jual Akun Cloud**. Superadmin dapat mengatur nama, deskripsi, harga dan status produk, lalu menambah login, akses serta petunjuk pada setiap stok. Perubahan dan penambahan stok memerlukan kata sandi superadmin dan kode 2FA bila aktif. Akses stok terenkripsi memakai VPS_SECRET_KEY; jaga kunci dan cadangan sesuai panduan keamanan. Stok yang belum terjual dapat dihapus. Tidak ada integrasi otomatis yang memverifikasi kepemilikan, kuota, status trial atau izin transfer akun: periksa sebelum memasukkan stok dan jelaskan batasannya. Harga AWS perlu diisi admin.

Pembeli membuka **Akun Cloud**, membayar lewat saldo atau QRIS lalu membuka **Akun Saya**. Akses hanya ditampilkan setelah verifikasi ulang akun. QRIS tidak mengunci stok; bila stok habis sebelum konfirmasi pembayaran, nilai produk dikembalikan ke saldo. Pembeli dapat melaporkan masalah login lewat Bantuan dalam 10 menit setelah penyerahan. Pemeriksaan dan penyelesaian laporan dilakukan admin secara manual.


<!-- /coderabbit-ai-generated:v1 -->

## VPS Cloud — tahap uji

1. Masuk sebagai superadmin, buka **VPS Cloud**. Pastikan kunci master terpasang. Tambahkan akun Civo milik operator, label, kode region dipisahkan koma tanpa spasi, bobot, batas instance dan anggaran USD. Masukkan API key dan konfirmasi kata sandi admin. Uji koneksi, lihat kuota lalu sinkronkan. Akun lain hanya dapat diuji koneksinya. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:762cf33fc7924e05a1123bf522c84089abed06454f068eb885e77239b8777728 -->

Pastikan akun yang dijual dapat dialihkan sesuai ketentuan penyedia; jelaskan status trial kepada pembeli.

<!-- /coderabbit-ai-generated:v1 --> Pastikan izin reseller, ketentuan penggunaan, kuota, biaya IP dan komitmen tagihan terlebih dahulu.
2. Pilih region, nama dan urutan publik, lalu image Ubuntu yang mendukung skrip awal dan fail2ban. Pilihan image berasal dari tiap region. Sinkronisasi harian; muat ulang halaman setelah sinkronisasi manual. Ukuran dipetakan berdasarkan RAM dan vCPU yang cocok. Jangan isi slug dari ingatan.
3. Tetapkan kurs USD/IDR dengan sumber, batas belanja global, batas per akun dan per jam, kuota per pelanggan serta jumlah grant harian. Enam harga awal Rp5.000, Rp6.000, Rp7.000, Rp8.000, Rp10.000 dan Rp15.000 belum memiliki durasi. Pilih hari, minggu atau 30 hari untuk setiap paket. Masukkan biaya USD termasuk tambahan yang relevan, utamakan tarif per jam. Tarif bulanan dikonversi ke estimasi per jam dengan pembagi 730. Margin adalah markup atas biaya; cadangan anggaran memakai 744 jam per pesanan, bukan invoice asli provider. Cek biaya secara berkala termasuk saat kurs berubah. Pengecualian harga harus diberi alasan tertulis dan tercatat. Harga murah dapat merugi. Matikan jeda hanya setelah uji aktivasi, penghapusan dan rekonsiliasi akun uji.
4. Verifikasi kontak lewat kanal bantuan sebelum menandai akun terverifikasi. Batas awal tiga VPS. Pesanan pertama ≥16 GB dapat ditinjau sebelum pembuatan. **Buat VPS gratis** memilih penerima, paket, lokasi, OS, jenis akses, alasan dan durasi (kosong = tanpa batas). Kuota dan anggaran tetap terpakai. Cabut dengan Hapus. Hentikan semua provisioning memblokir penjualan dan pembuatan baru, tidak membatalkan permintaan yang sudah dikirim.
5. Pelanggan memilih `/vps` lalu membayar via saldo atau QRIS dan melihat `/my-vps`. Akses awal: pengguna `zeta`, kata sandi acak atau SSH Ed25519. Ubah kata sandi SSH setelah login. Kata sandi awal bukan kata sandi terkini. Aksi tersedia: mulai, matikan, mulai ulang, firewall SSH/Web/RDP (port saja, tidak memasang layanan), perpanjang saldo setelah jendela aktivasi sebelum kedaluwarsa, hapus permanen dengan konfirmasi. Mematikan server tidak mengakhiri biaya. Hapus otomatis setelah lewat tenggang 24 jam. Tidak ada snapshot otomatis.
6. Garansi aktivasi 10 menit sejak provider aktif dengan IP: pemeriksaan status dan keterjangkauan TCP 22 IPv4 pada IP pesanan yang cocok, bukan verifikasi password. Kegagalan provider yang terkonfirmasi saat aktivasi mengembalikan dana ke saldo; penolakan SSH saja dapat disebabkan konfigurasi pelanggan dan perlu pemeriksaan manual. Aksi **Lapor tidak bisa login** membuat laporan. Pantau laporan, tag `zeta-order-…`, pesanan tertunda dan anomali setiap hari. Periksa sumber daya yang belum cocok langsung di provider; sistem tidak menghapus yatim secara spekulatif. Bila ada penyalahgunaan, tangguhkan dari pesanan, simpan bukti dan hubungi provider. Pengawasan otomatis CPU/trafik dan tindakan abuse berbasis telemetri belum tersedia.

Referensi operator: [Civo Instances](https://www.civo.com/api/instances), [quota](https://www.civo.com/api/quota), [VPC](https://www.civo.com/api/vpc), [harga](https://www.civo.com/pricing). DigitalOcean, Linode, Vultr, Hetzner dan AWS Lightsail belum dibuka untuk penjualan. Validasi ulang syarat reseller dan biaya saat berhenti untuk masing-masing sebelum membuka penjualan. Belum ada implementasi EC2, reinstall, reset password SSH, rDNS, resize dari panel, atau perpindahan otomatis setelah permintaan pembuatan yang ambigu.

<!-- /coderabbit-ai-generated:v1 -->

Masuk ke https://admin.zeetasi.my.id/login. Superadmin mengelola peran di Administrasi. Peran terbatas dapat mengakses modul games dan/atau support. Ubah izin dengan menyimpan nama peran yang sama. Operator tidak dapat memberikan akses atau melihat data pembayaran. Audit menampilkan 300 aktivitas terakhir, cari dengan tanggal ISO, aksi atau email lalu unduh CSV.

1. Paket: pilih nama, harga rupiah, hari dan kuota. Centang Sesi tambahan untuk menambah kuota pelanggan yang mempunyai akun sewa aktif. Paket nonaktif disembunyikan dari penjualan. Hanya gunakan akses gratis atas keputusan admin; tindakan ini tidak membuat transaksi.
2. Pelanggan: cari email, pilih paket dan berikan akses, atau tangguhkan pengguna. Suspend membatalkan login, dan pemeriksaan sesi berkala menghentikan emulator.
3. Koleksi Game: pilih satu atau beberapa JAR, sertakan JAD dengan nama dasar yang sama. Setiap JAR diproses terpisah. Jika satu unggahan gagal, periksa game yang sudah masuk sebelum mengulang. Gunakan Versi baru di bawah judul yang benar. Pilih versi lalu Simpan untuk rollback. Hapus hanya versi nonaktif yang tidak pernah dirujuk sesi. Gunakan Aktif untuk menonaktifkan publikasi.
4. Administrasi: preset global menggunakan JSON dari editor. Nama sama mengganti preset. Preset default berlaku bila pelanggan belum menyimpan pengaturan pribadi. Notifikasi mengirim pengumuman kepada semua akun yang ada. Bantuan menerima satu jawaban per tiket dari UI.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:12a4c882d4d8ab7d96d3bc93af97410a85a7077d601409e63d6b63abe5caacb5 -->

5. **Emulator → Hapus sesi** tersedia untuk superadmin. Setelah dikonfirmasi, ZetaVNC memutus koneksi, menghapus kontainer dan volume Docker milik sesi, lalu menghapus riwayat serta cadangan RMS sesi tersebut. Jika pembersihan Docker gagal, sesi tetap terlihat dan bisa dicoba lagi. **Hentikan** tetap bisa dipakai untuk melepas kontainer sambil menyimpan progres. Tunggu status Starting selesai sebelum menghapus.

Server menampilkan RAM, disk, load dan uptime host. Pembayaran menampilkan invoice dan pemeriksaan status. Cadangan menjalankan pg_dump dari portal. Restore tetap melalui operator VPS.

<!-- /coderabbit-ai-generated:v1 -->

Alias `/jar-manager` dan `/jad-manager` membuka koleksi, `/vnc` dan `/instances` membuka sesi, `/subscriptions` membuka pelanggan dan `/servers` membuka monitoring. Hubungi admin@zeetasi.my.id atau support@zeetasi.my.id, WhatsApp 085762554515.
