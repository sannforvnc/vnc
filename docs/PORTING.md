<!-- coderabbit-ai-generated:v1 -->

# Porting backend Rust

Backend Rust adalah alat verifikasi lokal: `cargo run --locked --manifest-path server/Cargo.toml -- migrate database/migrations` menerapkan SQL yang sama pada PostgreSQL lokal. Gunakan PGDATABASE untuk menunjuk database uji kosong. Mode `check` hanya mendengarkan di 127.0.0.1:3300 dan menyediakan health check. Installer produksi tetap menyalakan Node.

| Alur | Referensi Node | Rust | Verifikasi |
|---|---|---|---|
| HTTP sehat | backend/src/server.js, /api/health | server/src/main.rs | Probe lokal Rust dan PostgreSQL |
| Migrasi dan admin awal | backend/src/setup.js, backend/src/db.js | server/src/main.rs | Migrasi dua kali dan interoperabilitas hash Argon2 |
| Login, sesi, peran dan penegakan 2FA | backend/src/auth.js, backend/src/factors.js, backend/src/app.js | Belum dipindah | npm test |
| Emulator, sesi, Viewer, region dan satpam jaringan | backend/src/runtime.js, backend/src/regions.js, backend/src/egress.js, backend/src/display.js | Belum dipindah | npm test |
| VPS, stok, saldo, paket dan refund | backend/src/vps/, backend/src/account-sales.js, backend/src/wallet.js, backend/src/pay.js | Belum dipindah | npm test |
| Fintar, webhook, proses rekonsiliasi | backend/src/gateways/, backend/src/payment-poller.js | Belum dipindah | backend/fintar.test.js |
| Email, akun, katalog, cadangan dan admin | backend/src/mail/, backend/src/catalog.js, backend/src/app.js | Belum dipindah | npm test |

Publikasi dan cutover Rust menunggu paritas login, izin, transaksi, job provider, file, WebSocket, Viewer dan worker, serta uji rollback pada database dan jaringan uji. Jangan mengarahkan trafik produksi ke mode check.
