<!-- coderabbit-ai-generated:v1 -->

# Porting backend Rust

Backend Rust adalah alat verifikasi lokal: `cargo run --locked --manifest-path server/Cargo.toml -- migrate database/migrations` menerapkan SQL yang sama pada PostgreSQL lokal. Gunakan PGDATABASE untuk menunjuk database uji kosong. Mode `check` hanya mendengarkan di 127.0.0.1:3300 dan menyediakan health check. Installer produksi tetap menyalakan Node.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:be87d5ad76d1660c4f523ed3e99105d803e103efe95367d1f51ee92dc0248b4b -->

| Alur | Referensi Node | Rust | Verifikasi |
|---|---|---|---|
| HTTP sehat | backend/src/server.js, /api/health | server/src/main.rs | Probe lokal Rust dan PostgreSQL |
| Migrasi dan admin awal | backend/src/setup.js, backend/src/db.js | server/src/main.rs | Migrasi dua kali dan interoperabilitas hash Argon2 |
| Login, sesi, peran dan penegakan 2FA | backend/src/auth.js, backend/src/factors.js, backend/src/app.js | Belum dipindah | npm test |
| Emulator, sesi, Viewer, region dan satpam jaringan | backend/src/runtime.js, backend/src/regions.js, backend/src/egress.js, backend/src/display.js | Belum dipindah | npm test |
| VPS, stok, saldo, paket dan refund | backend/src/vps/, backend/src/account-sales.js, backend/src/wallet.js, backend/src/pay.js | Belum dipindah | npm test |
| Penerimaan webhook Fintar | POST /api/fintar/webhook, backend/src/gateways/webhook.js | server/src/fintar_webhook.rs (khusus uji lokal) | tests/rust-fintar.sh |
| Pembuatan invoice, konfirmasi Fintar, admin webhook dan pelunasan | backend/src/gateways/, backend/src/pay.js, backend/src/payment-poller.js | Belum dipindah | backend/fintar.test.js |
| Email, akun, katalog, cadangan dan admin | backend/src/mail/, backend/src/catalog.js, backend/src/app.js | Belum dipindah | npm test |

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e40a1719ee4873579143201c3d85a190aef7ae76e6ec924b9f6cb41f15acfb56 -->

Untuk menguji penerimaan Fintar, jalankan `cargo build --locked --manifest-path server/Cargo.toml` lalu `bash tests/rust-fintar.sh`. Pengujian memakai PostgreSQL lokal dengan akses peer dan izin membuat database uji, serta dependensi Node dari `npm ci`. Binary mendengarkan di loopback dengan mode `check-fintar` dan hanya menerima database dengan awalan `zeta_rust_test_`. Webhook memeriksa signature pada byte asli dan menyimpan ringkasan event ke antrean PostgreSQL. Uji integrasi memakai poller Node dan respons provider tiruan untuk memeriksa bahwa event dapat diproses tanpa kredit ganda.

Publikasi dan cutover Rust menunggu paritas login, izin, transaksi, job provider, file, WebSocket, Viewer dan worker, serta uji rollback pada database dan jaringan uji. Jangan mengarahkan trafik produksi ke mode check.

<!-- /coderabbit-ai-generated:v1 -->
