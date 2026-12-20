<!-- coderabbit-ai-generated:v1 -->

# API ZetaVNC

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:3267701703517b40e74df9b0103ca39ca44239be9539f2d23d99f7622f303519 -->

Semua rute HTTP menggunakan awalan `/api`. Format JSON kecuali upload multipart. Mutasi memerlukan Origin yang sama dan cookie HttpOnly, kecuali callback HMAC dan webhook email Bearer; endpoint login/pendaftaran tidak memerlukan cookie. Respons gagal berisi `error`. Kode 400 data invalid, 401 sesi berakhir, 403 tidak berhak, 409 konflik, 503 layanan tidak tersedia.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:068638eb071938e285438145f8c16fcc3b0c3cf52b59cba8b61009eec1dccb6a -->

- Publik: GET `/health`, `/packages`; POST `/register` (name, email, password, khusus pelanggan), `/login` (email, password). Host admin menentukan ruang autentikasi. GET `/me` mengembalikan data portal sesuai pemilik atau peran. POST `/logout` membatalkan token.
<!-- coderabbit-ai-generated:v1 -->
- Pendaftaran belum membuat sesi. POST /verify-email (email, code, otp bila aktif), /resend-verification, /forgot-password, /reset-password (email, password, code atau link), /request-login-code, /login-code dan /auth/google (idToken, bukti penautan, otp). Login belum terverifikasi mengembalikan 403 needsVerification kecuali pelanggan lama. GET /config hanya mengembalikan googleLogin. POST /smtp2go/webhook menerima JSON event dan rcpt dengan token Bearer. GET /account, POST /account/preferences, /account/change dan /account/revoke untuk pelanggan. GET dan POST /email hanya superadmin.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:926784a572bdf2168c99ea798572b69780ee1ec388a7305a5b01c86fb6b5436c -->

- Pelanggan: POST `/games` (jar, jad opsional), `/favorite` (game, on), `/start` (game, profile), `/start/template` (game), `/session` (id, action stop/restart/logs), `/automation` (id, minutes, recover), `/access` (id), `/save` (id, restore), `/control` (game, config), `/support` (question), `/read`, `/profile` (name, theme, old dan password opsional). WebSocket `/vnc/:id` menggunakan cookie serta subprotokol binary.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:7edabee1540ca5694fc3c9f3524e7a30107f56de31d5ffddf09ead093074faa4 -->

`POST /start/template` memulai sesi dari versi aktif game publik dengan profil dari katalog, dengan pemeriksaan masa sewa, kuota, dan kapasitas yang sama seperti `POST /start`. Untuk file pribadi, kirim JAR/JAD melalui `POST /games` dan pakai `game` dari respons saat memanggil `POST /start`. `GET /me` mengembalikan `sub.used` untuk jumlah slot paket yang sedang terpakai. Admin dapat mengatur `template_profile` melalui `POST /games/edit`; gunakan nama profil dari `GET /me`. `POST /games/edit` juga menerima boolean `needs_network` untuk game publik. `GET /me` menyertakan `runs[].diagnosis` (teks atau null); aksi `logs` hanya mengembalikan ringkasan diagnosis di field `logs`.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->
- Admin: POST `/packages`, `/users`, `/games/upload`, `/games/edit`, `/games/remove`, `/games/category`, `/roles`, `/admins`, `/presets`, `/notifications`, `/support`, `/stop`, `/check` dan `/backups`. Lihat validasi di backend/src/app.js dan formulir di frontend/src/App.jsx. Daftar pengelolaan terbaru dibatasi untuk invoice, audit dan sesi.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:71195a1d2fa5d7e28b8d601915746bbfdfeab9378ea197a83688cc478216a55e -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:eac3584d0dd39f399f5d733d4ab84b59f0df0e94f53def7407ef8d84e02009c7 -->

## Pembayaran online

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b2d731a7fa877796a3bad61ff16e3e82245ddfd385a4e5aba030b89674e0b86a -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:bd0bd3e0f976db9bad70a083b37c46d2d4cbe2d497324ed2e9e0e22f8367aa31 -->

Produksi hanya menawarkan QRIS dan VA melalui Fintar. Semua rute memakai awalan `/api`. GET `/payment-methods` dan bidang `methods` pada GET `/me` pelanggan memberikan code, label, min, max, group dan feeBearer untuk Fintar. Katalog Fintar diambil di server, disimpan lima menit dan dibatasi pada metode yang didukung. Jika katalog gagal diambil, server memakai batas bawaan; penyedia tetap bisa menolak transaksi. Kode historis qris_v1 hanya untuk tampilan riwayat; invoice lama tidak diperiksa atau dilunasi dari gateway lama.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:faa291bd4d576a31a2d94575e9a472e08fd144eb84a6f24ccb59ca69093380f9 -->

| method | Metode | Minimum nominal |
|---|---|---:|
| qris_v1 | Riwayat pembayaran lama | Tidak tersedia untuk invoice baru |
| qris_v2 (bawaan produksi) | Fintar Direct API, qris | Rp1.000 atau batas katalog yang lebih tinggi |
| va_bri, va_bni, va_mandiri, va_permata, va_cimb, va_danamon, va_maybank | Virtual Account Fintar | min_amount per bank, bawaan Rp10.000 |

<!-- /coderabbit-ai-generated:v1 -->

Maksimum Rp10.000.000 atau batas katalog yang lebih rendah. POST `/wallet/topup` menerima misalnya `{"amount":25000,"method":"va_bri"}`. POST `/purchase` menerima id paket dan method. POST `/wallet/buy` untuk kind vps dan `/account-order` tetap memakai payment=qris untuk online, dengan method tambahan; payment=wallet tetap saldo. Harga produk berasal dari database. Untuk Fintar di atas Rp1 juta tampilkan syarat penyerahan digital dan sertakan `delivery` (YYYY-MM-DD hari ini WIB) sebelum mengirim. Server menolak metode yang belum tersedia (503).

FINTAR_FEE_BEARER=customer (bawaan): total bayar = nominal + biaya; net harus sama dengan harga pesanan. merchant: total bayar = harga, biaya mengurangi penerimaan. Batas diperiksa juga pada total jawaban gateway. Saldo dikreditkan sebesar plan.price saja. VA tidak dapat di-refund, tidak memesan stok saat pending; penyelesaian stok habis mengikuti aturan saldo internal. Tidak ada refund API.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f9f69078c8b45a107bbe75535df9195b29b096f034c555835d2a3c1e44c0d1ce -->

POST `/fintar/webhook` memverifikasi Fintar-Event-Id dan Fintar-Signature-V1 pada body mentah dengan toleransi 300 detik. Event yang cocok dicatat dan masuk antrean dalam satu transaksi. Respons 200 tidak menunggu API Fintar. Poller memeriksa pembayaran lewat GET transaksi; pelunasan tetap membutuhkan kecocokan identitas, mata uang, mode, waktu dan nominal. Event yang sama hanya dicatat sekali. `GET /payment-events` dan `POST /payment-events/retry` tersedia untuk superadmin.

<!-- /coderabbit-ai-generated:v1 -->

Poller memproses maksimal 20 per putaran sekitar semenit; VA pending lebih dari 30 menit diperiksa tiap 10 menit. Ada cek akhir setelah masa berlaku ditambah 10 menit. Batas GET 1/detik per transaksi dan anggaran 300 permintaan/menit berlaku dalam satu proses; gunakan satu proses per key. Dua portal memakai POST /check dengan id invoice.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f06d508817b898c07e2bd7a03a509d42e3b8d8c8b15d06560b8e9fd0f71b48f7 -->

## Riwayat pembayaran ZetaPay

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:4271c2817adc786e418346fc80c646da2ccf7838ce4d681a1e3e48fbe1f1472a -->

Konfigurasi kunci ZetaPay tidak digunakan pada instalasi produksi baru.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:fea50a5351a7c8856b2dad03c3d629698110fa5cf59b74fb8979104e693d4b7b -->

Invoice lama tetap dapat dilihat. Untuk pembayaran yang sudah dilakukan ke metode lama, cocokkan catatan transaksi secara manual melalui Bantuan.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:892450a41aa63dccb38467f50f9def39038138f55e6c5797d37cf16226567e9e -->

Aktivasi hanya terjadi setelah gateway menyatakan `paid: true`, status `PAID`, dan identitas invoice, mata uang, nominal serta transaksi cocok. Lock database dan unique constraint mencegah aktivasi ganda. Perpanjangan dihitung dari tanggal kedaluwarsa atau waktu pembayaran, mana yang lebih baru. Pembelian paket baru langsung memberi masa aktif dan slot setelah pembayaran sah. Invoice sesi tambahan yang sudah diterbitkan sebelum perubahan tetap mengikuti snapshot ketentuan lama. Ketidakpastian pembuatan invoice ditandai UNKNOWN; jangan membuat pembayaran ulang sebelum memeriksa gateway.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:0d7e46aac48e70057155ee6e3b20976fc9da1f79c2a3b75a3d217e5fdac49c72 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:c26ae7ca66dd2ab38698509e57414b9c6356f81e0c9855b7259f854e270cd638 -->

Route ZetaPay lama tidak tersedia pada server dengan NODE_ENV=production.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:96ed64353cd996d61f717681a54598af2a016164602ad6636646a22975c1c6be -->

<!-- /coderabbit-ai-generated:v1 -->

## Saldo dan sesi gratis

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:eb2786b03546206a29b5b03861729f44a159c1cd75d9d983fab596e68c7595bd -->

- Pelanggan: `POST /api/wallet/topup` menerima `amount` dan `method` (batas per metode di atas), membuat invoice pembayaran, dan memakai verifikasi biasa. Saldo bertambah sesuai nominal top up yang diminta setelah pembayaran sah, tanpa memasukkan selisih kode unik atau biaya layanan. `GET /api/me` memuat saldo dan 50 transaksi terakhir.

<!-- /coderabbit-ai-generated:v1 -->
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:89e5f47ccaa67c908b0af9bc4c2877f9cc50fce65803b8c799aff1c11af46ac5 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:0088b6acd5c8f51902ea771926330aced90660e017b9ed56f2175056f6efdc1f -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:83508388b57620f04fbbdf8e611001aa8037777d0b585a299433083dbcc7c131 -->

- Pelanggan: `POST /api/wallet/buy` menerima `id` paket, `price` yang ditampilkan portal, dan `requestId` UUID. Saldo didebit dan paket diaktifkan dalam satu transaksi; ID yang sama untuk transaksi yang sama mencegah pengulangan debit. Pembelian langsung lewat QRIS dan VA tetap tersedia. Semua paket dapat dibeli tanpa langganan sebelumnya. Pembelian berikutnya menambah masa aktif dan memakai kuota pilihan baru hanya untuk periode baru. Slot lama dari transaksi sesi tambahan tetap berlaku sesuai syarat awalnya.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->
- Superadmin: `POST /api/wallet/credit` menerima `id` pelanggan, `amount` rupiah dalam string (hingga 20 digit), `note`, dan `requestId` UUID. Mutasi menyimpan identitas admin, saldo akhir, dan catatan.
- Superadmin: `POST /api/instances` menerima `customer` (ID pelanggan atau `null` untuk admin sendiri), `game`, dan `profile`. Sesi tidak memotong saldo atau memakai kuota paket; batas kapasitas server tetap berlaku. Sesi milik admin dapat dimainkan lewat browser di panel admin. Sesi untuk pelanggan tampil di portal pelanggan dan dapat digunakan lewat Viewer jika WireGuard sudah siap.

<!-- /coderabbit-ai-generated:v1 -->
