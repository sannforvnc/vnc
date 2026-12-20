<!-- coderabbit-ai-generated:v1 -->

# Satu kali pemasangan pada VPS baru

Gunakan rilis yang sama untuk kode aplikasi dan bootstrap. Untuk VPS Ubuntu 22.04 yang kosong, arahkan ketiga record A DNS-only (zetavnc, admin, vnc) ke IP publik baru; hapus record AAAA yang tidak sesuai. Jalankan bootstrap dengan SHA lengkap rilis dan IP sebagai argumen. Skrip mengecek port SSH, resolver dan NTP sebelum memasang paket.

Siapkan kata sandi admin, key SMTP2GO, dan (bila pembayaran diaktifkan) API key serta signing secret Fintar dengan mode yang sama. Masukkan melalui prompt, bukan dalam perintah atau chat. Buat endpoint webhook di dashboard Fintar untuk https://zetavnc.zeetasi.cloud/api/fintar/webhook dan pilih payment.paid, payment.expired, payment.failed. Jangan gunakan key Sandbox pada database yang melayani pembayaran nyata.

Installer membangun kedua portal, menjalankan migrasi dan menguji kesehatan API di kedua hostname HTTPS. Panel **Webhook Fintar** hanya menampilkan metadata event yang lolos verifikasi, tanpa payload atau key. Event diproses melalui pemeriksaan latar; respons 200 berarti event sudah tercatat, bukan transaksi selesai. Gunakan tombol antrekan ulang bila diperlukan.

Produksi tetap memakai Node selama Rust belum mencapai paritas. Pada konfigurasi produksi, pembayaran baru hanya melalui Fintar dan callback lama tidak terdaftar. Invoice historis tetap ada; statusnya tidak diubah dan tidak lagi diperiksa ke gateway lama. Tes kompatibilitas gateway lama hanya aktif di lingkungan nonproduksi.

Sesudah pemasangan, uji login, sesi Orbit dan Viewer. Uji Fintar Sandbox dengan database dan domain terpisah; verifikasi riwayat event dan status invoice. Periksa worker region dari admin sebelum memakainya. Tanpa backup lama, akun, saldo, invoice dan simpanan lama tidak ikut dipindah.