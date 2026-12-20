<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:aadd047cea74ea7555c0c186f498def241bb62e599e1768abcc8d60062f1c57a -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f1660b5b254a9401777e3ca0d06ced06c0caf31c8d44e325dd9682e1f98c9fc5 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:138394e74060e46ca5935a2ccb145acbab9c49bb3fb7d7fcf2a76cf7cc5fea36 -->

# Administrasi ZetaVNC

## Worker dari SSH

Superadmin dengan 2FA aktif membuka Server → Region VPS → Tambah region lewat SSH. Gunakan VPS kosong, kunci enkripsi VPS terpasang, ADMIN_HOST dan PUBLIC_URL yang benar. Cocokkan sidik jari SHA256 melalui konsol penyedia (ssh-keygen -lf pada berkas host public key yang sesuai) sebelum mengisi password atau kunci privat tanpa passphrase. Periksa langkah instalasi di panel. Autentikasi baru diperlukan untuk tindakan berikutnya. Jika gagal sebelum kunci terpasang, ulangi penambahan; sesudahnya gunakan Coba lagi. Lihat [panduan](REGIONS.md).

Drain menutup penerimaan sesi, termasuk permintaan restart. Tunggu sesi berakhir sebelum merawat agen. Hapus agen hanya ketika tidak ada referensi sesi tersimpan. Log dibatasi pada kategori status; grafik memakai maksimal 60 sampel sejak worker tersambung. Muat ulang panel untuk memperbarui data.

<!-- /coderabbit-ai-generated:v1 -->

## Stok akun cloud

Buka **Admin → Jual Akun Cloud**. Superadmin dapat mengatur nama, deskripsi, harga dan status produk, lalu menambah login, akses serta petunjuk pada setiap stok. Perubahan dan penambahan stok memerlukan kata sandi superadmin dan kode 2FA bila aktif. Akses stok terenkripsi memakai VPS_SECRET_KEY; jaga kunci dan cadangan sesuai panduan keamanan. Stok yang belum terjual dapat dihapus. Tidak ada integrasi otomatis yang memverifikasi kepemilikan, kuota, status trial atau izin transfer akun: periksa sebelum memasukkan stok dan jelaskan batasannya. Harga AWS perlu diisi admin.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:2b378c8bc71bcef7546dc19e45ff89115a0bea58bbb91319008ccfa7d27e3e34 -->

Pembeli membuka **Akun Cloud**, membayar lewat saldo, QRIS atau VA lalu membuka **Akun Saya**. Akses hanya ditampilkan setelah verifikasi ulang akun. Pembayaran online tidak mengunci stok; bila stok habis sebelum konfirmasi pembayaran, nilai produk dikembalikan ke saldo. Pembeli dapat melaporkan masalah login lewat Bantuan dalam 10 menit setelah penyerahan. Pemeriksaan dan penyelesaian laporan dilakukan admin secara manual.

<!-- /coderabbit-ai-generated:v1 -->


<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:00b7ced29015546aab18ee77be0f74c25ee20df085c2b23f8e630ce929f7f769 -->

## VPS Cloud — tahap uji

Untuk menghubungkan Civo dengan formulir sederhana, gunakan **Hubungkan Civo** seperti dijelaskan pada langkah 3. Langkah 1–2 menjelaskan metode pengaturan manual lanjutan.

<!-- /coderabbit-ai-generated:v1 -->

1. Masuk sebagai superadmin, buka **VPS Cloud**. Pastikan kunci master terpasang. Tambahkan akun Civo milik operator, label, kode region dipisahkan koma tanpa spasi, bobot, batas instance dan anggaran USD. Masukkan API key dan konfirmasi kata sandi admin. Uji koneksi, lihat kuota lalu sinkronkan. Akun lain hanya dapat diuji koneksinya. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:762cf33fc7924e05a1123bf522c84089abed06454f068eb885e77239b8777728 -->

Pastikan akun yang dijual dapat dialihkan sesuai ketentuan penyedia; jelaskan status trial kepada pembeli.

<!-- /coderabbit-ai-generated:v1 --> Pastikan izin reseller, ketentuan penggunaan, kuota, biaya IP dan komitmen tagihan terlebih dahulu.
2. Pilih region, nama dan urutan publik, lalu image Ubuntu yang mendukung skrip awal dan fail2ban. Pilihan image berasal dari tiap region. Sinkronisasi harian; muat ulang halaman setelah sinkronisasi manual. Ukuran dipetakan berdasarkan RAM dan vCPU yang cocok. Jangan isi slug dari ingatan.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f69b51c19e7111692e7a217e26f4fb8745d91e887fc9c573ea3e76d1bab99b3c -->

3. **Hubungkan Civo** memeriksa token lalu menyinkronkan ukuran, lokasi, dan image Ubuntu yang tersedia. Akun Civo aktif yang sudah ada ikut menggunakan sinkronisasi otomatis. Data ukuran yang belum dipetakan ditampilkan sebagai belum tersedia untuk dibeli. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:dd0e6b995fd5c8af1b9d013fe43bf8851fd85066454bc35147b7e8a7be261d18 -->

Enam harga awal ditetapkan untuk 30 hari: 1 GB Rp5.000, 2 GB Rp6.000, 4 GB Rp7.000, 8 GB Rp8.000, 16 GB Rp10.000, dan 32 GB Rp15.000. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f12bc45ce9ed4871d578b48f390257d1f659432702c34e2746f1dae91b2f6fea -->

Harga, nama, dan spesifikasi yang sudah diedit admin dipertahankan; satuan paket asli diubah menjadi 30 hari.

<!-- /coderabbit-ai-generated:v1 --> Civo tidak mengembalikan harga jual IDR atau durasi dalam daftar ukuran; ukuran lain memerlukan harga sebelum dijual.

<!-- /coderabbit-ai-generated:v1 --> <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:999d8e8f15d454349e480a570e3c521b1c320488ef41d6e3609794bd6bcbfa7d -->

Saat **menerbitkan** harga katalog otomatis, periksa kurs dan margin; penyimpangan perlu alasan tercatat. Lihat [portal dan VPS](HOME-VPS.md).

<!-- /coderabbit-ai-generated:v1 --> <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:5ba8f0cd3e7ef4571f00d47a3debb9da4a1663b453c17d75ebe0255202b8de6f -->

Batas belanja global dan akun, kuota, serta tombol penghentian tetap berlaku; akun Civo baru dimulai dengan anggaran USD 0 dan penjualan tidak dibuka otomatis. Katalog otomatis tidak memerlukan kurs untuk transaksi: kurs digunakan untuk menghitung laba dan margin dalam rupiah. Paket yang diatur manual tetap mengikuti pemeriksaan kurs dan margin.

<!-- /coderabbit-ai-generated:v1 --> Cadangan biaya memakai 744 jam per pesanan dan merupakan perkiraan. Harga murah dapat merugi; periksa tagihan provider. Matikan jeda hanya setelah uji aktivasi, penghapusan dan rekonsiliasi akun uji.

<!-- /coderabbit-ai-generated:v1 -->
4. Verifikasi kontak lewat kanal bantuan sebelum menandai akun terverifikasi. Batas awal tiga VPS. Pesanan pertama ≥16 GB dapat ditinjau sebelum pembuatan. **Buat VPS gratis** memilih penerima, paket, lokasi, OS, jenis akses, alasan dan durasi (kosong = tanpa batas). Kuota dan anggaran tetap terpakai. Cabut dengan Hapus. Hentikan semua provisioning memblokir penjualan dan pembuatan baru, tidak membatalkan permintaan yang sudah dikirim.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:6f91e89fb82cde68d441302d2f94c4a8b50034baee3e9438571d3dc2173f5762 -->

5. Pelanggan memilih `/vps` lalu membayar via saldo, QRIS atau VA dan melihat `/my-vps`. Akses awal: pengguna `zeta`, kata sandi acak atau SSH Ed25519. Ubah kata sandi SSH setelah login. Kata sandi awal bukan kata sandi terkini. Aksi tersedia: mulai, matikan, mulai ulang, firewall SSH/Web/RDP (port saja, tidak memasang layanan), perpanjang saldo setelah jendela aktivasi sebelum kedaluwarsa, hapus permanen dengan konfirmasi. Mematikan server tidak mengakhiri biaya. Hapus otomatis setelah lewat tenggang 24 jam. Tidak ada snapshot otomatis.

<!-- /coderabbit-ai-generated:v1 -->
6. Garansi aktivasi 10 menit sejak provider aktif dengan IP: pemeriksaan status dan keterjangkauan TCP 22 IPv4 pada IP pesanan yang cocok, bukan verifikasi password. Kegagalan provider yang terkonfirmasi saat aktivasi mengembalikan dana ke saldo; penolakan SSH saja dapat disebabkan konfigurasi pelanggan dan perlu pemeriksaan manual. Aksi **Lapor tidak bisa login** membuat laporan. Pantau laporan, tag `zeta-order-…`, pesanan tertunda dan anomali setiap hari. Periksa sumber daya yang belum cocok langsung di provider; sistem tidak menghapus yatim secara spekulatif. Bila ada penyalahgunaan, tangguhkan dari pesanan, simpan bukti dan hubungi provider. Pengawasan otomatis CPU/trafik dan tindakan abuse berbasis telemetri belum tersedia.

Referensi operator: [Civo Instances](https://www.civo.com/api/instances), [quota](https://www.civo.com/api/quota), [VPC](https://www.civo.com/api/vpc), [harga](https://www.civo.com/pricing). DigitalOcean, Linode, Vultr, Hetzner dan AWS Lightsail belum dibuka untuk penjualan. Validasi ulang syarat reseller dan biaya saat berhenti untuk masing-masing sebelum membuka penjualan. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:2ad8f312170cec32513bbd55ce6838983607ec06a3ce18f4d3a5903e30c1170b -->

rDNS dan kenaikan ukuran lewat admin dijelaskan di [panduan VPS](HOME-VPS.md). Belum ada implementasi EC2, reinstall, reset password SSH atau perpindahan otomatis setelah permintaan pembuatan yang ambigu.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8fbe7910d6e3d3f4d71b97a2062644732af98a20704e124063c20960d62a9878 -->

Masuk ke https://admin.zeetasi.cloud/login. Superadmin mengelola peran di Administrasi. Peran terbatas dapat mengakses modul games dan/atau support. Ubah izin dengan menyimpan nama peran yang sama. Operator tidak dapat memberikan akses atau melihat data pembayaran. Audit menampilkan 300 aktivitas terakhir, cari dengan tanggal ISO, aksi atau email lalu unduh CSV.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:3e6cab43ca68887b23e5eb1871a633be0a7c53e5bb64d0c355c0bcbb462c8c8f -->

**Superadmin → Email**: atur batas verifikasi akun lama (awal 30 hari sejak migrasi), lihat DNS, status SMTP2GO, masa berlaku TLS/RDAP, jumlah bounce/komplain/berhenti berlangganan, dan 100 log terbaru per ID pelanggan. Log tidak berisi kode. Masukkan ID pengguna untuk mengirim ulang verifikasi. Pengumuman berupa banner, opsi email dibatasi kuota dan preferensi. Kosongkan banner untuk menutupnya. Tanggal tidak diketahui perlu diperiksa di registrar. **Tetap perpanjang zeetasi.cloud**, karena alamat RealVNC vnc.zeetasi.cloud harus tetap DNS-only.

<!-- /coderabbit-ai-generated:v1 -->

Pelanggan lama dapat masuk, tetapi wajib verifikasi sebelum pembelian, top up atau memulai ulang sesi setelah tenggat. Verifikasi alamat email tidak menggantikan verifikasi kontak VPS. Pelanggan bisa mengeluarkan perangkat, mengatur preferensi, ganti email dengan dua kode atau menutup akun di Pengaturan. Penutupan menyamarkan profil dan membatalkan akses, bukan menghapus catatan layanan dan keuangan. Lihat [migrasi](DOMAIN.md) dan [email](SMTP2GO.md).

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:1eb92dd124a9191b827963f99ca48470025704529ff37e082ca4d45b3b67f661 -->

1. Paket: pilih nama, harga rupiah, hari dan kuota. Setiap paket memberi masa aktif dan kuota setelah dibeli, tanpa syarat memiliki paket sebelumnya. Pembelian ulang memperpanjang masa aktif; kuota paket mengikuti paket terbaru. Paket nonaktif disembunyikan dari penjualan. Hanya gunakan akses gratis atas keputusan admin; tindakan ini tidak membuat transaksi.

<!-- /coderabbit-ai-generated:v1 -->
2. Pelanggan: cari email, pilih paket dan berikan akses, atau tangguhkan pengguna. Suspend membatalkan login, dan pemeriksaan sesi berkala menghentikan emulator.
3. Koleksi Game: pilih satu atau beberapa JAR, sertakan JAD dengan nama dasar yang sama. Setiap JAR diproses terpisah. Jika satu unggahan gagal, periksa game yang sudah masuk sebelum mengulang. Gunakan Versi baru di bawah judul yang benar. Pilih versi lalu Simpan untuk rollback. Hapus hanya versi nonaktif yang tidak pernah dirujuk sesi. Gunakan Aktif untuk menonaktifkan publikasi.
4. Administrasi: preset global menggunakan JSON dari editor. Nama sama mengganti preset. Preset default berlaku bila pelanggan belum menyimpan pengaturan pribadi. Notifikasi mengirim pengumuman kepada semua akun yang ada. Bantuan menerima satu jawaban per tiket dari UI.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:12a4c882d4d8ab7d96d3bc93af97410a85a7077d601409e63d6b63abe5caacb5 -->

5. **Emulator → Hapus sesi** tersedia untuk superadmin. Setelah dikonfirmasi, ZetaVNC memutus koneksi, menghapus kontainer dan volume Docker milik sesi, lalu menghapus riwayat serta cadangan RMS sesi tersebut. Jika pembersihan Docker gagal, sesi tetap terlihat dan bisa dicoba lagi. **Hentikan** tetap bisa dipakai untuk melepas kontainer sambil menyimpan progres. Tunggu status Starting selesai sebelum menghapus.

Server menampilkan RAM, disk, load dan uptime host. Pembayaran menampilkan invoice dan pemeriksaan status. Cadangan menjalankan pg_dump dari portal. Restore tetap melalui operator VPS.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8f48c77904b1581a2713b760309b6fb9a648cfa2525e6eb72e3f2e707389874f -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e4eed5f7bf5016ef27bbd9d8bbf1022f17b6f06d330f861bf98c29e82a095b9a -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:7ca66bcf34d8859fa18853881f4136de196457d78a1c469491cf229309d0b18c -->

Alias `/jar-manager` dan `/jad-manager` membuka koleksi, `/vnc` dan `/instances` membuka sesi, `/subscriptions` membuka pelanggan dan `/servers` membuka monitoring. Hubungi admin@zeetasi.cloud atau support@zeetasi.cloud, WhatsApp 085762554515.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:5b7948a4797007e58b3188ece56974ea472fa2bc9b327dce2c41fd852e20ae62 -->

### Invoice pembayaran online

Buka **Pembayaran → Invoice Pembayaran**. Cocokkan UUID, gateway, metode dan total. **Cek status** meminta status langsung dari penyedia. Untuk UNKNOWN, periksa invoice yang sama; jangan menambah saldo manual hanya berdasarkan bukti transfer. Konfirmasi VA bisa memerlukan beberapa jam. Periksa antrean tinjauan VPS bila kuota sudah penuh saat pembayaran masuk. Lihat [konfigurasi Fintar](INSTALL.md) dan [aturan nominal](API.md).

### Cek pembayaran dan aktivasi sesi

<!-- /coderabbit-ai-generated:v1 -->

Dari direktori aplikasi, jalankan sebagai pengguna layanan yang bisa membaca konfigurasi database (ganti `123` dengan ID pelanggan):

```bash
npm run check:activation -- 123
```

Skrip hanya membaca database. Hasilnya mencakup saldo, kuota saat ini, sesi tambahan, dan hingga 50 mutasi saldo serta 50 invoice terbaru untuk pembelian paket dan top up. `addon_without_active_base` berarti ada sesi tambahan yang belum kedaluwarsa, tetapi paket utama tidak aktif. Aktifkan paket utama untuk memakai sisa kuotanya selama sesi tambahan masih berlaku. `quota_full` berarti sesi yang masih berjalan sudah memakai seluruh kuota. Jika `paid_topup_without_wallet_entry` atau `paid_without_payment_record` berisi ID, cocokkan invoice dengan riwayat gateway dan database sebelum melakukan koreksi manual. Skrip tidak memutar ulang pembayaran atau menambah saldo.


<!-- /coderabbit-ai-generated:v1 -->
