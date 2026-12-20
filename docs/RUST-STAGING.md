<!-- coderabbit-ai-generated:v1 -->

# Portal Rust — staging terisolasi

Produksi masih menjalankan backend lama. Jangan arahkan Nginx produksi ke artefak staging. Mode `portal` hanya menerima database lokal bernama `zeta_rust_test_*`. Gunakan data sintetis, tanpa salinan rahasia produksi. Untuk pemulihan awal lihat [RECOVERY](RECOVERY.md). Server baru mulai kosong sesuai laporan pemilik; jangan menjalankan pemasangan baru pada server yang telah aktif.

## Uji

Dari akar repo, gunakan Rust 1.93.1 dengan rustfmt dan clippy, PostgreSQL lokal dengan autentikasi peer dan hak CREATEDB, Python 3, OpenSSL. `scripts/verify.sh --local` membuat database sementara, menguji restore sebelum migrasi 031, menerapkan migrasi dua kali, menjalankan tes HTTP dan menghapus database sementara. Tanpa opsi, skrip juga menguji rekonsiliasi Docker dan persyaratan cgroup (image ubuntu:22.04 dan zetavnc); rilis tetap diblokir sampai gerbang E2E lengkap.

Artefak CI memuat binary, server/assets dan database/migrations. Periksa dengan `sha256sum -c staging.tar.gz.sha256` dari sumber CI tepercaya. Jalankan hanya di mesin staging dengan direktori hasil ekstraksi sebagai direktori kerja:

```sh
export PGDATABASE=zeta_rust_test_demo PORT=3307 WEB_HOST=127.0.0.1:3307 ADMIN_HOST=admin.example.test
createdb "$PGDATABASE"
./zetavnc-port migrate database/migrations
./zetavnc-port portal
```

Gunakan ADMIN_EMAIL dan ADMIN_PASSWORD melalui pengelola rahasia saat migrasi pertama. ADMIN_ALLOWED_IPS opsional (daftar IP literal, dipisah koma); reverse proxy harus menimpa X-Real-IP. Hanya superadmin tersedia. EMAIL_PEPPER minimal 32 karakter untuk antrean kode, pengirim email Rust belum terpasang. Sesi pelanggan yang diingat berlaku 30 hari, diperpanjang saat tersisa kurang dari 15 hari hingga maksimum 90 hari. Sesi admin dan pelanggan biasa 12 jam. Portal Rust tidak menggunakan faktor kedua sesuai perubahan permintaan pemilik; jangan hubungkan data admin produksi.

## Pembayaran dan batas pengujian

FINTAR_SANDBOX=1 memerlukan FINTAR_API_KEY mode test dan FINTAR_WEBHOOK_SECRET_TEST. ZETA_FIXTURE_PORT khusus penyedia tiruan lokal, jangan set saat uji Sandbox. URL target POST /api/fintar/webhook pada host pelanggan HTTPS tanpa redirect. Periksa NTP, log Nginx, WAF, mode endpoint, status jeda dan pilihan event di dashboard. Panel hanya menampilkan event yang diterima setelah verifikasi. Tidak ada bukti penyebab kegagalan webhook produksi. Biaya pra-bayar estimasi; tagihan memakai total dari penyedia. QR dibuat server Rust sebagai SVG agar tidak memerlukan pustaka QR browser.

Portal belum menjalankan emulator/worker atau menyediakan fitur lengkap admin, VPS dan akun cloud. Rekonsiliasi hanya untuk kontainer lokal yang hilang setelah 90 detik; Docker gagal dibaca tidak membebaskan slot. Game starter tidak diimpor lagi; entri lama dipertahankan karena asal setiap baris tidak dapat dipastikan. Tidak ada perpindahan trafik atau rollback produksi otomatis pada tahap ini.