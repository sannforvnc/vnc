<!-- coderabbit-ai-generated:v1 -->

# Portal Rust — staging terisolasi

Produksi masih menjalankan backend lama. Jangan arahkan Nginx produksi ke artefak staging. Mode `portal` hanya menerima database lokal bernama `zeta_rust_test_*`. Gunakan data sintetis, tanpa salinan rahasia produksi. Untuk pemulihan awal lihat [RECOVERY](RECOVERY.md). Server baru mulai kosong sesuai laporan pemilik; jangan menjalankan pemasangan baru pada server yang telah aktif.

## Uji

Dari akar repo, gunakan Rust 1.93.1 dengan rustfmt dan clippy, PostgreSQL lokal dengan autentikasi peer dan hak CREATEDB, Python 3, OpenSSL. `scripts/verify.sh --local` membuat database sementara, menguji restore sebelum migrasi 031, menerapkan migrasi dua kali, menjalankan tes HTTP dan menghapus database sementara. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:27d7e4f384830815fa2d21b9477b8f310d3125bc944e839b087595f77067c853 -->

Opsi sandbox menambah pemeriksaan Chromium dan simulasi rollback. Gunakan scripts/vps-selftest.sh untuk Docker dan provider Sandbox.

<!-- /coderabbit-ai-generated:v1 -->

Artefak CI memuat binary, server/assets dan database/migrations. Periksa dengan `sha256sum -c staging.tar.gz.sha256` dari sumber CI tepercaya. Jalankan hanya di mesin staging dengan direktori hasil ekstraksi sebagai direktori kerja:

```sh
export PGDATABASE=zeta_rust_test_demo PORT=3307 WEB_HOST=127.0.0.1:3307 ADMIN_HOST=admin.example.test
createdb "$PGDATABASE"
./zetavnc-port migrate database/migrations
./zetavnc-port portal
```

Gunakan ADMIN_EMAIL dan ADMIN_PASSWORD melalui pengelola rahasia saat migrasi pertama. ADMIN_ALLOWED_IPS opsional (daftar IP literal, dipisah koma); reverse proxy harus menimpa X-Real-IP. Hanya superadmin tersedia. EMAIL_PEPPER minimal 32 karakter untuk antrean kode, <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:42163f2546a9dcf3c3424c94e1c7c93a4348d8122306534823a236b7fb44d430 -->

atur ZETA_SENDMAIL ke lokasi absolut sendmail untuk pengiriman.

<!-- /coderabbit-ai-generated:v1 --> Sesi pelanggan yang diingat berlaku 30 hari, diperpanjang saat tersisa kurang dari 15 hari hingga maksimum 90 hari. Sesi admin dan pelanggan biasa 12 jam. Portal Rust tidak menggunakan faktor kedua sesuai perubahan permintaan pemilik; jangan hubungkan data admin produksi.

## Pembayaran dan batas pengujian

FINTAR_SANDBOX=1 memerlukan FINTAR_API_KEY mode test dan FINTAR_WEBHOOK_SECRET_TEST. ZETA_FIXTURE_PORT khusus penyedia tiruan lokal, jangan set saat uji Sandbox. URL target POST /api/fintar/webhook pada host pelanggan HTTPS tanpa redirect. Periksa NTP, log Nginx, WAF, mode endpoint, status jeda dan pilihan event di dashboard. Panel hanya menampilkan event yang diterima setelah verifikasi. Tidak ada bukti penyebab kegagalan webhook produksi. Biaya pra-bayar estimasi; tagihan memakai total dari penyedia. QR dibuat server Rust sebagai SVG agar tidak memerlukan pustaka QR browser.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:4c220872034d3f63dc7e90615f7e26da1001732cb1d39d8d9df3c130d8a11e60 -->

## Pengelolaan portal Rust

- Atur SITE_FOUNDED_YEAR jika tahun resmi diketahui. Nilai tersimpan di halaman admin didahulukan. Kosongkan keduanya untuk memakai tahun pendaftar pertama, atau tahun berjalan bila belum ada pendaftar (WIB).
- Di /admin, balas tiket yang belum dijawab. Pelanggan menerima notifikasi di beranda. Ekspor CSV dibatasi 5.000 aksi terakhir dan hanya tersedia untuk superadmin.
- Di /admin/pelanggan, cari ID, email atau nama. Penangguhan mencabut sesi login. Koreksi saldo memerlukan alasan dan dibatasi Rp10 juta per transaksi. Ledger dan audit dicatat bersama perubahan saldo.
- Di /admin/paket, terbitkan paket baru, ubah harga, atau hentikan penjualan. Voucher massal 1–50 kode memakai ketentuan paket saat diterbitkan, berlaku tujuh hari dan hanya bisa ditukar sekali. Simpan kode segera; database hanya menyimpan digest.
- Uji lokal memakai PostgreSQL sungguhan dan Docker tiruan terbatas pada proses anak pengujian. Uji mencakup kegagalan start, batas slot, izin jaringan dan stop. Pengujian ini tidak mengukur performa game.

## Batas emulator

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e06566dcedbc81c1fbdb09a25f213dd25797143cd6310541fa517807376bb824 -->

Lihat [PORTING](PORTING.md) untuk worker, bridge, batas layanan VPS manual, akun cloud dan pengujian. PLAYER_SECRET minimal 32 karakter harus stabil. Mode player tetap memakai pengelola sesi lama. Installer dan update Rust hanya untuk staging terpisah.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->