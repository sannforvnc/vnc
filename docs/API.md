<!-- coderabbit-ai-generated:v1 -->

# API ZetaVNC

Semua rute HTTP menggunakan awalan `/api`. Format JSON kecuali upload multipart. Mutasi memerlukan Origin yang sama dan cookie HttpOnly, kecuali callback HMAC. Respons gagal berisi `error`. Kode 400 data invalid, 401 sesi berakhir, 403 tidak berhak, 409 konflik, 503 layanan tidak tersedia.

- Publik: GET `/health`, `/packages`; POST `/register` (name, email, password, khusus pelanggan), `/login` (email, password). Host admin menentukan ruang autentikasi. GET `/me` mengembalikan data portal sesuai pemilik atau peran. POST `/logout` membatalkan token.
- Pelanggan: POST `/games` (jar, jad opsional), `/favorite` (game, on), `/start` (game, profile), `/session` (id, action stop/restart/logs), `/automation` (id, minutes, recover), `/access` (id), `/save` (id, restore), `/control` (game, config), `/support` (question), `/read`, `/profile` (name, theme, old dan password opsional). WebSocket `/vnc/:id` menggunakan cookie serta subprotokol binary.
- Admin: POST `/packages`, `/users`, `/games/upload`, `/games/edit`, `/games/remove`, `/games/category`, `/roles`, `/admins`, `/presets`, `/notifications`, `/support`, `/stop`, `/check` dan `/backups`. Lihat validasi di backend/src/app.js dan formulir di frontend/src/App.jsx. Daftar pengelolaan terbaru dibatasi untuk invoice, audit dan sesi.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:71195a1d2fa5d7e28b8d601915746bbfdfeab9378ea197a83688cc478216a55e -->

## Zeetasi Pay (ZetaPay)

Rujukan: https://zeetasi.qzz.io/docs. Isi `GATEWAY_API_KEY` di `.env` pada server ZetaVNC. API key dikirim ke gateway melalui header `X-API-Key`; jangan menyimpannya di frontend. Tidak ada callback URL atau callback secret yang wajib untuk pemeriksaan otomatis. Pengaturan dan pemantauan transaksi di sisi gateway sendiri harus siap, termasuk QRIS dan sesi penyedia yang masih aktif sesuai dokumentasinya.

POST `/purchase` membuat order UUID dan snapshot paket, lalu memanggil `/create-qris`. Backend memeriksa invoice melalui `/check-payment` saat layanan mulai dan sekitar setiap menit setelah putaran sebelumnya selesai, hingga 20 invoice per putaran. Invoice tertunda atau tidak pasti tetap diperiksa setelah layanan hidup kembali. Invoice `EXPIRED` mendapat pemeriksaan terakhir setelah masa tenggang gateway 10 menit. Gangguan gateway akan dicoba ulang; antrean besar dapat menambah waktu tunggu. Pelanggan juga dapat memakai tombol Cek status.

Aktivasi hanya terjadi setelah gateway menyatakan `paid: true`, status `PAID`, dan identitas invoice, mata uang, nominal serta transaksi cocok. Lock database dan unique constraint mencegah aktivasi ganda. Perpanjangan dihitung dari tanggal kedaluwarsa atau waktu pembayaran, mana yang lebih baru. Paket tambahan memerlukan sewa dasar aktif. Ketidakpastian pembuatan invoice ditandai UNKNOWN; jangan membuat pembayaran ulang sebelum memeriksa gateway.

Webhook adalah opsi tambahan: jika dipakai, isi `CALLBACK_SECRET` pada kedua sisi dan atur URL gateway ke `https://zetavnc.zeetasi.my.id/api/callback`. Handler memverifikasi HMAC dan tetap memeriksa status ke gateway. Pembayaran merchant nyata dan kontrak nominal dengan kode unik masih harus diuji.

<!-- /coderabbit-ai-generated:v1 -->
