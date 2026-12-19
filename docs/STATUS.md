<!-- coderabbit-ai-generated:v1 -->

# Hasil fase integrasi

Diuji dalam sandbox Ubuntu 26.04, Node 24, PostgreSQL 18, image runtime Ubuntu 22.04 dan Java 17. Ini bukan sertifikasi produksi.

- `npm run db` berhasil pada database baru dan berulang. `npm run build` menghasilkan dua portal. `npm test`: tujuh hasil lulus termasuk suite induk. Pengujian mencakup autentikasi dan Origin, peran bantuan, isolasi data, JAR/JAD rusak, versioning, rollback, callback HMAC, nilai pembayaran, idempotensi, renewal, expiry, dan tombol multi-pointer. Respons pembayaran hanya fixture di proses uji.
- Chromium desktop: 18 rute admin. Chromium viewport 390×844: 11 rute pelanggan privat. Pemeriksaan judul, error dan overflow, bukan seluruh kombinasi form. Login, Orbit, noVNC, OK, D-Pad, keyboard, kontrol tambahan, perubahan posisi, ukuran, opacity dan mapping diperiksa. Parameter WebSocket binary disesuaikan setelah disconnect awal. Klien vncdotool eksternal berhasil menangkap layar lewat loopback.
- Pengujian Orbit saja dalam kontainer tanpa tiga limit cgroup, karena host sandbox menolak memory.max dan pids.max. Limit produksi tetap wajib pada kode. Boot, restart, stop, pemulihan setelah proses dimatikan, persistensi skor, arsip RMS, restore setelah perubahan dan pg_dump/pg_restore database terpisah diuji. Statistik CPU terbaca; RAM tidak tersedia. Belum ada benchmark kapasitas.
- Belum diuji: merchant QRIS nyata atau sandbox resmi, instalasi host Ubuntu 22.04 lengkap, DNS/TLS publik, Android Chrome dan Safari fisik, VPN pelanggan, multi-sesi simultan di bawah beban, batas cgroup nyata, waktu timer dan seluruh konfigurasi profil. Uji ulang saat prasyarat tersedia.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:c20bcda1b811c0f1ff38335e014f7eb69159d4c9f93bab118cacad568b373ae6 -->

## Pembayaran multi-metode

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:7ec13788eeca6fe632c9c4b08abcaa0f6d816b35d6c2142d4999259e6e7b965e -->

Node 24 dan PostgreSQL 18 lokal: instalasi bersih dependensi, migrasi baru dan berulang, peningkatan skema 028 berisi invoice lama, build pelanggan/admin dan tes backend berhasil. Uji HTTP dan fetch tiruan mencakup QRIS v1/v2, VA, keempat jenis pesanan, nominal, mode, retry, validasi webhook, konfirmasi terlambat dan balapan rekonsiliasi. Installer diuji dengan perintah sistem tiruan. Chromium 390×844 dengan data tiruan: QR dari browser, instruksi, VA, batas minimum, tanggal pengiriman, paket, VPS dan akun cloud.

<!-- /coderabbit-ai-generated:v1 -->

Belum diuji pada Sandbox Fintar (key test tidak tersedia), simulate-payment, webhook HTTPS publik, transaksi live, tarif aktual, bank nyata, Cloudflare atau VPS produksi. Kontrak mengikuti spesifikasi yang diberikan; dokumentasi Fintar tidak dapat dimuat saat implementasi. Verifikasi dengan [langkah Sandbox](INSTALL.md) sebelum mengaktifkan live. ZetaPay tidak menggunakan Sandbox Fintar.

## Fase berikutnya

<!-- /coderabbit-ai-generated:v1 -->

Lengkapi kebijakan kapasitas/kuota disk, kredensial VNC berumur pendek dengan rotasi mandiri dan akses privat terkelola, isolasi broker Docker, recovery terdistribusi, backup RMS terjadwal, pemulihan penuh, penjadwalan sesi, idle timeout, profil custom, FPS/audio, serta pengujian perangkat nyata. Perluas tampilan katalog dengan cover/screenshot, popularitas dan rekomendasi. Lengkapi manajemen akun, avatar, histori perangkat, tiket multi-balasan dan lampiran, grafik, pengumuman terjadwal, maintenance, voucher, referral, pencarian global, notifikasi, pengaturan preset lanjutan dan gestur. Audit seluruh kontrol serta integrasi merchant sebelum peluncuran.
