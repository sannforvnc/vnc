<!-- coderabbit-ai-generated:v1 -->

# Porting backend Rust

Backend Rust adalah alat verifikasi lokal: `cargo run --locked --manifest-path server/Cargo.toml -- migrate database/migrations` menerapkan SQL yang sama pada PostgreSQL lokal. Gunakan PGDATABASE untuk menunjuk database uji kosong. Mode `check` hanya mendengarkan di 127.0.0.1:3300 dan menyediakan health check. Installer produksi tetap menyalakan Node.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:be87d5ad76d1660c4f523ed3e99105d803e103efe95367d1f51ee92dc0248b4b -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:426809ee2127bcfff4dc699f89ade818d36c211e882818a7298c06b9a353d63b -->

| Alur | Referensi Node | Rust | Verifikasi |
|---|---|---|---|
| HTTP sehat | backend/src/server.js, /api/health | server/src/main.rs | Probe lokal Rust dan PostgreSQL |
| Migrasi dan admin awal | backend/src/setup.js, backend/src/db.js | server/src/main.rs | Migrasi dua kali dan interoperabilitas hash Argon2 |
| Validasi sesi yang sudah terbit, aktivitas dan pencabutan | backend/src/auth.js, backend/src/app.js | server/src/sessions.rs (khusus DB uji di loopback) | tests/rust-sessions.mjs lewat tests/rust-fintar.sh |
| Login, penerbitan sesi, peran dan penegakan 2FA | backend/src/auth.js, backend/src/factors.js, backend/src/app.js | Belum dipindah | npm test |
| Emulator, sesi, Viewer, region dan satpam jaringan | backend/src/runtime.js, backend/src/regions.js, backend/src/egress.js, backend/src/display.js | Belum dipindah | npm test |
| VPS, stok, saldo, paket dan refund | backend/src/vps/, backend/src/account-sales.js, backend/src/wallet.js, backend/src/pay.js | Belum dipindah | npm test |
| Penerimaan webhook Fintar | POST /api/fintar/webhook, backend/src/gateways/webhook.js | server/src/fintar_webhook.rs (khusus uji lokal) | tests/rust-fintar.sh |
| Pemeriksaan Fintar dan pelunasan invoice yang sudah punya ID provider | backend/src/pay.js, backend/src/payment-poller.js, backend/src/wallet.js, backend/src/db.js, backend/src/account-sales.js, backend/src/vps/orders.js | server/src/fintar_client.rs, server/src/fintar_poll.rs, server/src/settlement.rs (satu putaran dengan provider tiruan) | tests/rust-fintar-poll.mjs lewat tests/rust-fintar.sh |
| Pembuatan dan pemulihan invoice tanpa ID provider, pemeriksaan manual, admin webhook | backend/src/gateways/, backend/src/pay.js, backend/src/payment-poller.js | Belum dipindah | backend/fintar.test.js |
| Email, akun, katalog, cadangan dan admin | backend/src/mail/, backend/src/catalog.js, backend/src/app.js | Belum dipindah | npm test |

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e40a1719ee4873579143201c3d85a190aef7ae76e6ec924b9f6cb41f15acfb56 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f923b4d79c4512a8136aa99a49408a4ef3b5778329bda4e14f5c28e0f68d8187 -->

Jalankan `cargo build --locked --manifest-path server/Cargo.toml` lalu `bash tests/rust-fintar.sh` untuk verifikasi lokal. Pengujian memakai PostgreSQL dengan akses peer dan izin membuat database uji, serta dependensi Node dari `npm ci`. Mode `check-fintar` menguji webhook; `check-fintar-poll <port-uji>` melakukan satu putaran pemeriksaan invoice menggunakan server Fintar tiruan di loopback; dan `check-sessions <port-uji>` menguji sesi pelanggan dan admin yang sudah terbit. Ketiga mode mensyaratkan awalan database `zeta_rust_test_`.

Pelunasan Rust menguji saldo, aktivasi paket, penyerahan atau pengembalian saldo akun cloud, dan antrean atau peninjauan VPS. Seluruh penulisan sebuah pelunasan dilakukan di satu transaksi. Nominal saldo dan anggaran dihitung tepat dalam PostgreSQL. Pembayaran untuk invoice tanpa ID provider masih memakai alur pemulihan Node. Sesi uji Rust mengenali token Node, memeriksa host dan Origin, memperpanjang sesi pelanggan dengan batas umur yang sama, dan mencabut token pada logout. Cookie yang terbentuk menggunakan atribut Secure; endpoint ini khusus untuk pengujian dan belum melayani portal produksi.

<!-- /coderabbit-ai-generated:v1 -->

Publikasi dan cutover Rust menunggu paritas login, izin, transaksi, job provider, file, WebSocket, Viewer dan worker, serta uji rollback pada database dan jaringan uji. Jangan mengarahkan trafik produksi ke mode check.

<!-- /coderabbit-ai-generated:v1 -->
