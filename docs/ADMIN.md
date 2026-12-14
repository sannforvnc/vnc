<!-- coderabbit-ai-generated:v1 -->

# Administrasi ZetaVNC

Masuk ke https://admin.zeetasi.my.id/login. Superadmin mengelola peran di Administrasi. Peran terbatas dapat mengakses modul games dan/atau support. Ubah izin dengan menyimpan nama peran yang sama. Operator tidak dapat memberikan akses atau melihat data pembayaran. Audit menampilkan 300 aktivitas terakhir, cari dengan tanggal ISO, aksi atau email lalu unduh CSV.

1. Paket: pilih nama, harga rupiah, hari dan kuota. Centang Sesi tambahan untuk menambah kuota pelanggan yang mempunyai akun sewa aktif. Paket nonaktif disembunyikan dari penjualan. Hanya gunakan akses gratis atas keputusan admin; tindakan ini tidak membuat transaksi.
2. Pelanggan: cari email, pilih paket dan berikan akses, atau tangguhkan pengguna. Suspend membatalkan login, dan pemeriksaan sesi berkala menghentikan emulator.
3. Koleksi Game: pilih satu atau beberapa JAR, sertakan JAD dengan nama dasar yang sama. Setiap JAR diproses terpisah. Jika satu unggahan gagal, periksa game yang sudah masuk sebelum mengulang. Gunakan Versi baru di bawah judul yang benar. Pilih versi lalu Simpan untuk rollback. Hapus hanya versi nonaktif yang tidak pernah dirujuk sesi. Gunakan Aktif untuk menonaktifkan publikasi.
4. Administrasi: preset global menggunakan JSON dari editor. Nama sama mengganti preset. Preset default berlaku bila pelanggan belum menyimpan pengaturan pribadi. Notifikasi mengirim pengumuman kepada semua akun yang ada. Bantuan menerima satu jawaban per tiket dari UI.
5. Emulator menampilkan riwayat/sesi dan tombol berhenti. Server menampilkan RAM, disk, load dan uptime host. Pembayaran menampilkan invoice dan pemeriksaan status. Cadangan menjalankan pg_dump dari portal. Restore tetap melalui operator VPS.

Alias `/jar-manager` dan `/jad-manager` membuka koleksi, `/vnc` dan `/instances` membuka sesi, `/subscriptions` membuka pelanggan dan `/servers` membuka monitoring. Hubungi admin@zeetasi.my.id atau support@zeetasi.my.id, WhatsApp 085762554515.
