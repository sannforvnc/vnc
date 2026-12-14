<!-- coderabbit-ai-generated:v1 -->

# API ZetaVNC

Semua rute HTTP menggunakan awalan `/api`. Format JSON kecuali upload multipart. Mutasi memerlukan Origin yang sama dan cookie HttpOnly, kecuali callback HMAC. Respons gagal berisi `error`. Kode 400 data invalid, 401 sesi berakhir, 403 tidak berhak, 409 konflik, 503 layanan tidak tersedia.

- Publik: GET `/health`, `/packages`; POST `/register` (name, email, password, khusus pelanggan), `/login` (email, password). Host admin menentukan ruang autentikasi. GET `/me` mengembalikan data portal sesuai pemilik atau peran. POST `/logout` membatalkan token.
- Pelanggan: POST `/games` (jar, jad opsional), `/favorite` (game, on), `/start` (game, profile), `/session` (id, action stop/restart/logs), `/automation` (id, minutes, recover), `/access` (id), `/save` (id, restore), `/control` (game, config), `/support` (question), `/read`, `/profile` (name, theme, old dan password opsional). WebSocket `/vnc/:id` menggunakan cookie serta subprotokol binary.
- Admin: POST `/packages`, `/users`, `/games/upload`, `/games/edit`, `/games/remove`, `/games/category`, `/roles`, `/admins`, `/presets`, `/notifications`, `/support`, `/stop`, `/check` dan `/backups`. Lihat validasi di backend/src/app.js dan formulir di frontend/src/App.jsx. Daftar pengelolaan terbaru dibatasi untuk invoice, audit dan sesi.

## Zeetasi Pay

Rujukan https://zeetasi.qzz.io/docs. Atur GATEWAY_API_KEY dan CALLBACK_SECRET di server. Konfigurasi CALLBACK_URL gateway ke https://zetavnc.zeetasi.my.id/api/callback dengan secret yang sama. Sinkronkan jam. Jangan menaruh kunci di Vite. Tanpa API key checkout tidak tersedia. Konfigurasikan pemantauan transaksi yang diharuskan penyedia.

POST `/purchase` menerima id paket. Server membuat order UUID dan snapshot paket, mengirim amount dan order_id ke `/create-qris` dengan X-API-Key. QR PNG menggunakan `/qr/{invoice_id}`. POST `/check` memanggil `/check-payment`. Rekonsiliasi berkala mengambil hingga 20 invoice belum pasti dalam 24 jam terakhir tiap menit. Ketidakpastian pembuatan disimpan UNKNOWN; periksa di dashboard merchant sebelum mencoba lagi.

POST `/callback`: verifikasi `X-Gateway-Signature` t dan v1 atas timestamp, titik dan body mentah (HMAC-SHA256, toleransi kurang dari 300 detik). Server mengecek kembali provider, status paid, ID, mata uang, nominal dasar serta payable_amount terhadap transaksi. Aktivasi memakai lock invoice, transaksi dan unique constraint. Pembayaran berhasil memperpanjang sewa dasar dari waktu terbesar antara kedaluwarsa lama dan waktu lunas. Paket tambahan memberi slot terpisah sejak pembayaran, hanya berguna ketika sewa dasar aktif. Perubahan paket dasar menerapkan kuota baru segera. Kontrak transaksi dengan kode unik masih harus dikonfirmasi pada akun merchant.
